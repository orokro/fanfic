/*
	Room.js
	-------

	One room's whole game: players, prompts, settings and the story in
	progress, as a state machine.

	  lobby  --host:start-->  story  --last turn / host:end-->  reveal
	    ^                                                          |
	    +-------------------------host:lobby-----------------------+

	The serializable state lives in `this.st` and is snapshotted to SQLite by
	RoomManager on every change. Everything else (who's connected, which
	plugins are linked, the live draft, the current vote) is runtime only.

	Timers are never stored as callbacks: the state holds absolute `endsAt`
	times and `_rearm()` derives the one pending timeout from the state. That
	way a server restart re-creates exactly the right timer.

	Every public action validates its caller and throws RoomError with a
	human-readable message on bad input; the socket layer sends that message
	back to the client.

	Hooks (all optional):
	  onChange(room, soft)       state changed; soft = vote tallies only
	  onDraft(room, draft)       live typing update { playerId, text }
	  onArchive(record)          a story finished; store it
	  onKick(room, playerId)     tell that player's sockets they're out
*/

import { PHASE, MODE, CT_PHASE, CANDIDATE_LABELS, normalizeVoteChoice } from '../../shared/protocol.js';
import { defaultSettings, sanitizeSettings, END_MODE, ORDER_MODE, WRITERS_MODE } from '../../shared/settings.js';
import { buildRound, nextPair, plannedTurns, shuffle } from './schedule.js';
import { countVotes, weightedScores, pickWinner } from './voting.js';
import * as ids from '../util/ids.js';

/**
 * An error whose message is safe to show the user.
 */
export class RoomError extends Error {}


/** Avatars handed out to players in join order (skipping taken ones). */
const EMOJIS = ['🦊', '🐙', '🦄', '🐸', '🐼', '🦖', '🐝', '🦉', '🐧', '🐯', '🦩', '🐨', '🦔', '🐳', '🦜', '🐢', '🦁', '🐌'];

/** Marker colours handed out to players (readable on notebook paper and on dark overlays). */
const COLORS = ['#ff5d73', '#3fa7ff', '#ffb627', '#3ecf8e', '#a66cff', '#ff8c42', '#1fc8c8', '#ff6fc8', '#8bc34a', '#5c7cfa', '#e0533d', '#00b894', '#c77dff', '#f9c74f', '#4cc9f0', '#f08a5d'];

/** Longest prompt text. */
export const PROMPT_MAX = 200;

/** Most prompts a room keeps. */
const PROMPT_LIMIT = 100;

/** Longest display name. */
const NAME_MAX = 24;

/** Seconds the host's Extend button adds. */
const EXTEND_SECONDS = 15;

/** Past stories listed in a room. */
const ARCHIVE_LIMIT = 30;

/** Seconds between chat prompts from one viewer. */
const CHAT_PROMPT_COOLDOWN = 20;


/**
 * Collapse whitespace and trim user text, capped at a length.
 *
 * @param {*} text
 * @param {number} max
 * @returns {string}
 */
export function cleanText(text, max) {
	return String(text ?? '')
		.replace(/[\u0000-\u001f\u007f]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, max)
		.trim();
}


export class Room {

	/**
	 * @param {Object} st - serializable room state (see Room.create)
	 * @param {Object} [hooks] - see file header
	 * @param {Object} [opts]
	 * @param {Function} [opts.rng] - rng(n) -> [0, n); crypto by default
	 * @param {Function} [opts.now] - clock; Date.now by default
	 * @param {number} [opts.maxPlayers=16]
	 */
	constructor(st, hooks = {}, opts = {}) {
		this.st = st;
		this.hooks = hooks;
		this.rng = opts.rng || ids.randInt;
		this.now = opts.now || Date.now;
		this.maxPlayers = opts.maxPlayers || 16;

		// runtime only
		this.connections = new Map();   // playerId -> open socket count
		this.plugins = new Map();       // instanceId -> { channel, playerName, sockets, promptTimes }
		this.widgets = 0;               // open widget sockets
		this.draft = null;              // { playerId, text } live typing (Web mode)
		this.votes = {};                // { instanceId: { voter: label } } current vote
		this._timer = null;
	}


	/**
	 * Make a brand new room with its host as the first player.
	 *
	 * @param {Object} args
	 * @param {string} args.code - unused room code (RoomManager picks it)
	 * @param {string} args.hostName
	 * @param {Object} [hooks]
	 * @param {Object} [opts] - see constructor
	 * @returns {{ room: Room, player: Object, token: string }}
	 */
	static create({ code, hostName }, hooks, opts) {
		const now = (opts?.now || Date.now)();
		const room = new Room({
			code,
			password: ids.roomPassword(),
			viewKey: ids.viewKey(),
			createdAt: now,
			lastActiveAt: now,
			players: [],
			prompts: [],
			settings: defaultSettings(),
			phase: PHASE.LOBBY,
			story: null,
			archive: [],
		}, hooks, opts);

		const { player, token } = room._addPlayer(hostName);
		player.isHost = true;
		return { room, player, token };
	}


	/**
	 * Rebuild a room from its stored snapshot and restart any pending timer.
	 *
	 * @param {Object} st - Room#toJSON() output
	 * @param {Object} [hooks]
	 * @param {Object} [opts]
	 * @returns {Room}
	 */
	static fromJSON(st, hooks, opts) {
		st.settings = sanitizeSettings(st.settings);
		const room = new Room(st, hooks, opts);
		room._rearm();
		return room;
	}


	/**
	 * Snapshot for storage.
	 *
	 * @returns {Object}
	 */
	toJSON() {
		return this.st;
	}


	/** @returns {string} */
	get code() {
		return this.st.code;
	}


	// =====================================================================
	// Change notification
	// =====================================================================

	/**
	 * Bump the activity time and tell the hooks.
	 *
	 * @param {boolean} [soft=false] - only vote tallies changed
	 */
	_changed(soft = false) {
		this.st.lastActiveAt = this.now();
		this.hooks.onChange?.(this, soft);
	}


	// =====================================================================
	// Players
	// =====================================================================

	/**
	 * @param {string} id
	 * @returns {Object|undefined}
	 */
	player(id) {
		return this.st.players.find((p) => p.id === id);
	}


	/**
	 * Players still in the room (not kicked / left), in lobby order.
	 *
	 * @returns {Array<Object>}
	 */
	members() {
		return this.st.players.filter((p) => p.status === 'active' || p.status === 'away');
	}


	/**
	 * Ids of players who can take turns right now (not away), in lobby order.
	 *
	 * @returns {Array<string>}
	 */
	eligibleIds() {
		return this.st.players.filter((p) => p.status === 'active').map((p) => p.id);
	}


	/**
	 * @param {string} playerId
	 * @returns {boolean}
	 */
	isConnected(playerId) {
		return (this.connections.get(playerId) || 0) > 0;
	}


	/**
	 * Throw unless the player is in the room and is the host.
	 *
	 * @param {string} playerId
	 * @returns {Object} the host player
	 */
	_requireHost(playerId) {
		const p = this.player(playerId);
		if (!p || !p.isHost || !this._isMember(p))
			throw new RoomError('Only the host can do that.');
		return p;
	}


	/**
	 * @param {Object} p
	 * @returns {boolean}
	 */
	_isMember(p) {
		return p.status === 'active' || p.status === 'away';
	}


	/**
	 * Make a display name unique within the room ("Greg", "Greg 2", ...).
	 *
	 * @param {string} raw
	 * @param {string} [exceptId] - player whose own name doesn't count as a clash
	 * @returns {string}
	 */
	_uniqueName(raw, exceptId) {
		const base = cleanText(raw, NAME_MAX) || 'Writer';
		const taken = new Set(this.members()
			.filter((p) => p.id !== exceptId)
			.map((p) => p.name.toLowerCase()));
		if (!taken.has(base.toLowerCase()))
			return base;
		for (let n = 2; ; n++) {
			const candidate = `${base.slice(0, NAME_MAX - 3)} ${n}`;
			if (!taken.has(candidate.toLowerCase()))
				return candidate;
		}
	}


	/**
	 * First item from a palette not already used by a member.
	 *
	 * @param {Array<string>} palette
	 * @param {string} field - 'emoji' | 'color'
	 * @returns {string}
	 */
	_freeFrom(palette, field) {
		const used = new Set(this.members().map((p) => p[field]));
		return palette.find((v) => !used.has(v)) || palette[this.st.players.length % palette.length];
	}


	/**
	 * Create a player record (no password check; callers do that).
	 *
	 * @param {string} name
	 * @returns {{ player: Object, token: string }}
	 */
	_addPlayer(name) {
		const token = ids.playerToken();
		const player = {
			id: ids.shortId(),
			name: this._uniqueName(name),
			emoji: this._freeFrom(EMOJIS, 'emoji'),
			color: this._freeFrom(COLORS, 'color'),
			tokenHash: ids.hashToken(token),
			isHost: false,
			status: 'active',
			skipStreak: 0,
			joinedAt: this.now(),
		};
		this.st.players.push(player);
		return { player, token };
	}


	/**
	 * Join as a new player (needs the password) or come back with a token.
	 *
	 * @param {Object} args
	 * @param {string} [args.name]
	 * @param {string} [args.password]
	 * @param {string} [args.token]
	 * @returns {{ player: Object, token: string, rejoined: boolean }}
	 */
	join({ name, password, token }) {

		// coming back on a saved token
		if (token) {
			const hash = ids.hashToken(token);
			const existing = this.st.players.find((p) => p.tokenHash === hash);
			if (existing) {
				if (existing.status === 'kicked')
					throw new RoomError('The host removed you from this room.');
				if (existing.status === 'left') {
					existing.status = 'active';
					existing.name = this._uniqueName(existing.name, existing.id);
					existing.isHost = false;
				}
				this._changed();
				return { player: existing, token, rejoined: true };
			}
		}

		if (!ids.safeEqual(String(password ?? '').trim().toLowerCase(), this.st.password))
			throw new RoomError('That password doesn\'t match this room.');

		if (this.members().length >= this.maxPlayers)
			throw new RoomError(`This room is full (${this.maxPlayers} players).`);

		const { player, token: newToken } = this._addPlayer(name);

		// a room with nobody left gets a host again
		if (!this.members().some((p) => p.isHost))
			player.isHost = true;

		this._changed();
		return { player, token: newToken, rejoined: false };
	}


	/**
	 * A socket for this player opened.
	 *
	 * @param {string} playerId
	 */
	connect(playerId) {
		this.connections.set(playerId, (this.connections.get(playerId) || 0) + 1);
		const p = this.player(playerId);
		if (p && p.status === 'away') {
			p.status = 'active';
			p.skipStreak = 0;
		}
		this._changed();
	}


	/**
	 * A socket for this player closed.
	 *
	 * @param {string} playerId
	 */
	disconnect(playerId) {
		const n = (this.connections.get(playerId) || 1) - 1;
		if (n <= 0)
			this.connections.delete(playerId);
		else
			this.connections.set(playerId, n);
		this._changed();
	}


	/**
	 * Change your own name and/or emoji.
	 *
	 * @param {string} playerId
	 * @param {Object} changes - { name?, emoji? }
	 */
	setProfile(playerId, { name, emoji } = {}) {
		const p = this.player(playerId);
		if (!p || !this._isMember(p))
			throw new RoomError('You\'re not in this room.');
		if (typeof name === 'string' && cleanText(name, NAME_MAX))
			p.name = this._uniqueName(name, p.id);
		if (typeof emoji === 'string' && EMOJIS.includes(emoji))
			p.emoji = emoji;
		this._changed();
	}


	/**
	 * Leave the room for good (the token still lets you back in).
	 *
	 * @param {string} playerId
	 */
	leave(playerId) {
		const p = this.player(playerId);
		if (!p || !this._isMember(p))
			return;
		this._removeFromPlay(p, 'left');
		this._changed();
	}


	/**
	 * Host removes a player. Their token stops working.
	 *
	 * @param {string} hostId
	 * @param {string} targetId
	 */
	kick(hostId, targetId) {
		this._requireHost(hostId);
		const p = this.player(targetId);
		if (!p || !this._isMember(p))
			throw new RoomError('That player isn\'t here.');
		if (p.id === hostId)
			throw new RoomError('You can\'t kick yourself. Make someone else host first, or leave.');
		this._removeFromPlay(p, 'kicked');
		this.hooks.onKick?.(this, p.id);
		this._changed();
	}


	/**
	 * Take a player out of play (left or kicked), moving the host role and
	 * the current turn on if they held either.
	 *
	 * @param {Object} p
	 * @param {string} status - 'left' | 'kicked'
	 */
	_removeFromPlay(p, status) {
		p.status = status;

		if (p.isHost) {
			p.isHost = false;
			const next = this.members().find((m) => this.isConnected(m.id)) || this.members()[0];
			if (next)
				next.isHost = true;
		}

		const story = this.st.story;
		if (this.st.phase !== PHASE.STORY || !story)
			return;

		if (story.mode === MODE.WEB && story.web.current === p.id) {
			if (story.web.currentIsFinal)
				story.web.finalNext = true;
			this._webNext();
		}
		else if (story.mode === MODE.CHATTOYS && story.ct.phase === CT_PHASE.WRITE)
			this._ctMaybeAllSubmitted();

		if (this.members().length === 0)
			this._finish();
	}


	/**
	 * Make another player the host.
	 *
	 * @param {string} hostId
	 * @param {string} targetId
	 */
	transferHost(hostId, targetId) {
		const host = this._requireHost(hostId);
		const target = this.player(targetId);
		if (!target || !this._isMember(target))
			throw new RoomError('That player isn\'t here.');
		host.isHost = false;
		target.isHost = true;
		this._changed();
	}


	/**
	 * Reorder players (the fixed turn order).
	 *
	 * @param {string} hostId
	 * @param {Array<string>} order - player ids in the new order
	 */
	reorder(hostId, order) {
		this._requireHost(hostId);
		if (!Array.isArray(order))
			throw new RoomError('Bad order.');
		const rank = new Map(order.map((id, i) => [id, i]));
		const big = order.length + this.st.players.length;
		this.st.players = this.st.players
			.map((p, i) => ({ p, k: rank.has(p.id) ? rank.get(p.id) : big + i }))
			.sort((a, b) => a.k - b.k)
			.map((x) => x.p);
		this._changed();
	}


	// =====================================================================
	// Plugins and widgets (runtime only)
	// =====================================================================

	/**
	 * A Chat-Toys plugin linked to this room.
	 *
	 * @param {string} instanceId
	 * @param {Object} info - { channel, playerName }
	 */
	pluginConnect(instanceId, { channel, playerName }) {
		const prev = this.plugins.get(instanceId);
		this.plugins.set(instanceId, {
			channel: cleanText(channel, 40) || 'chat',
			playerName: cleanText(playerName, NAME_MAX),
			sockets: (prev?.sockets || 0) + 1,
			promptTimes: prev?.promptTimes || new Map(),
		});
		this._changed();
	}


	/**
	 * @param {string} instanceId
	 */
	pluginDisconnect(instanceId) {
		const p = this.plugins.get(instanceId);
		if (!p)
			return;
		p.sockets--;
		if (p.sockets <= 0)
			this.plugins.delete(instanceId);
		this._changed();
	}


	/**
	 * Which player (if any) a plugin says it belongs to.
	 *
	 * @param {Object} plugin - entry from this.plugins
	 * @returns {Object|undefined} player
	 */
	pluginPlayer(plugin) {
		const name = (plugin?.playerName || '').toLowerCase();
		return name ? this.members().find((p) => p.name.toLowerCase() === name) : undefined;
	}


	/** @param {number} delta - +1 / -1 */
	widgetCount(delta) {
		this.widgets = Math.max(0, this.widgets + delta);
	}


	// =====================================================================
	// Prompts
	// =====================================================================

	/**
	 * Add a story prompt from a player or from chat (via a plugin).
	 *
	 * @param {string} text
	 * @param {Object} from - { playerId } or { instanceId, author }
	 * @returns {Object} the prompt
	 */
	addPrompt(text, from) {
		const clean = cleanText(text, PROMPT_MAX);
		if (clean.length < 3)
			throw new RoomError('That prompt is too short.');

		let prompt;
		if (from.playerId) {
			const p = this.player(from.playerId);
			if (!p || !this._isMember(p))
				throw new RoomError('You\'re not in this room.');
			prompt = { source: 'player', playerId: p.id, author: p.name };
		}
		else {
			const plugin = this.plugins.get(from.instanceId);
			if (!plugin)
				throw new RoomError('That chat isn\'t linked to this room.');
			if (this.st.phase !== PHASE.LOBBY)
				throw new RoomError('Prompts open again after this story.');

			// per-viewer cooldown
			const author = cleanText(from.author, 40) || 'viewer';
			const key = author.toLowerCase();
			const last = plugin.promptTimes.get(key) || 0;
			if (this.now() - last < CHAT_PROMPT_COOLDOWN * 1000)
				throw new RoomError('Slow down a little.');
			plugin.promptTimes.set(key, this.now());
			prompt = { source: 'chat', author, channel: plugin.channel };
		}

		const dupe = this.st.prompts.find((pr) => pr.text.toLowerCase() === clean.toLowerCase());
		if (dupe)
			return dupe;

		if (this.st.prompts.length >= PROMPT_LIMIT)
			throw new RoomError('The prompt list is full. Delete a few first.');

		const record = { id: ids.shortId(), text: clean, at: this.now(), usedIn: null, ...prompt };
		this.st.prompts.push(record);
		this._changed();
		return record;
	}


	/**
	 * Delete a prompt (your own, or any if you're host).
	 *
	 * @param {string} playerId
	 * @param {string} promptId
	 */
	removePrompt(playerId, promptId) {
		const p = this.player(playerId);
		const prompt = this.st.prompts.find((pr) => pr.id === promptId);
		if (!p || !prompt)
			return;
		if (!p.isHost && prompt.playerId !== p.id)
			throw new RoomError('Only the host can delete other people\'s prompts.');
		this.st.prompts = this.st.prompts.filter((pr) => pr.id !== promptId);
		this._changed();
	}


	// =====================================================================
	// Settings
	// =====================================================================

	/**
	 * Host changes room settings (lobby only).
	 *
	 * @param {string} hostId
	 * @param {Object} partial
	 */
	updateSettings(hostId, partial) {
		this._requireHost(hostId);
		if (this.st.phase === PHASE.STORY)
			throw new RoomError('Settings are locked while a story is running.');
		this.st.settings = sanitizeSettings(partial, this.st.settings);
		this._changed();
	}


	// =====================================================================
	// Starting / ending a story
	// =====================================================================

	/**
	 * Host starts a story.
	 *
	 * @param {string} hostId
	 * @param {Object} pick - { promptId } | { text } | { random: true }
	 */
	start(hostId, pick = {}) {
		const host = this._requireHost(hostId);
		if (this.st.phase !== PHASE.LOBBY)
			throw new RoomError('Head back to the lobby first.');
		if (this.eligibleIds().length === 0)
			throw new RoomError('Nobody is here to write.');

		// choose the prompt
		let prompt;
		if (pick.promptId)
			prompt = this.st.prompts.find((pr) => pr.id === pick.promptId);
		else if (pick.text)
			prompt = this.addPrompt(pick.text, { playerId: host.id });
		else if (pick.random) {
			const unused = this.st.prompts.filter((pr) => !pr.usedIn);
			const pool = unused.length ? unused : this.st.prompts;
			prompt = pool[this.rng(pool.length || 1)];
		}
		if (!prompt)
			throw new RoomError('Pick a prompt (or add one) first.');

		const settings = { ...this.st.settings };
		const mode = settings.mode;
		const slug = ids.shortId(10);
		prompt.usedIn = slug;

		this.st.story = {
			id: slug,
			slug,
			mode,
			settings,
			prompt: { text: prompt.text, author: prompt.author, source: prompt.source, channel: prompt.channel || null },
			lines: [],
			scores: {},
			status: 'active',
			startedAt: this.now(),
			endedAt: null,
			paused: false,
			pausedRemaining: null,
			web: null,
			ct: null,
		};
		this.st.phase = PHASE.STORY;
		this.draft = null;
		this.votes = {};

		if (mode === MODE.WEB) {
			this.st.story.web = {
				round: 0,
				order: [],
				pos: -1,
				current: null,
				currentSince: 0,
				currentIsFinal: false,
				lastWriter: null,
				turnsDone: 0,
				finalNext: false,
				turnEndsAt: null,
			};
			this._webNext();
		}
		else {
			this.st.story.ct = {
				turn: 0,
				totalTurns: plannedTurns(settings, this.eligibleIds().length, MODE.CHATTOYS),
				phase: CT_PHASE.WRITE,
				endsAt: null,
				writers: [],
				submissions: {},
				candidates: [],
				winner: null,
				isFinal: false,
				finalNext: false,
				pair: { queue: [], last: [] },
			};
			this._ctBeginTurn();
		}

		this._changed();
	}


	/**
	 * Host ends the story now. With no lines written it just goes back to
	 * the lobby (nothing worth keeping).
	 *
	 * @param {string} hostId
	 */
	endNow(hostId) {
		this._requireHost(hostId);
		const story = this.st.story;
		if (this.st.phase !== PHASE.STORY || !story)
			return;
		if (story.lines.length === 0) {
			this._clearTimer();
			this.st.story = null;
			this.st.phase = PHASE.LOBBY;
			this.draft = null;
			this._changed();
			return;
		}
		this._finish();
		this._changed();
	}


	/**
	 * Host takes everyone from the reveal back to the lobby.
	 *
	 * @param {string} hostId
	 */
	backToLobby(hostId) {
		this._requireHost(hostId);
		if (this.st.phase !== PHASE.REVEAL)
			return;
		this.st.phase = PHASE.LOBBY;
		this.st.story = null;
		this._changed();
	}


	/**
	 * Host: whoever writes next gets the wrap-up banner.
	 *
	 * @param {string} hostId
	 */
	finalNext(hostId) {
		this._requireHost(hostId);
		const story = this._requireStory();
		if (story.mode === MODE.WEB)
			story.web.finalNext = true;
		else
			story.ct.finalNext = true;
		this._changed();
	}


	/**
	 * Host pauses / resumes the story (stops the clock and blocks submits).
	 *
	 * @param {string} hostId
	 * @param {boolean} paused
	 */
	setPaused(hostId, paused) {
		this._requireHost(hostId);
		const story = this._requireStory();
		paused = !!paused;
		if (story.paused === paused)
			return;

		const field = story.mode === MODE.WEB ? story.web : story.ct;
		const endsKey = story.mode === MODE.WEB ? 'turnEndsAt' : 'endsAt';
		if (paused) {
			story.pausedRemaining = field[endsKey] ? Math.max(0, field[endsKey] - this.now()) : null;
			field[endsKey] = null;
		}
		else if (story.pausedRemaining != null) {
			field[endsKey] = this.now() + story.pausedRemaining;
			story.pausedRemaining = null;
		}
		story.paused = paused;
		this._rearm();
		this._changed();
	}


	/**
	 * Host adds time to the current clock.
	 *
	 * @param {string} hostId
	 */
	extend(hostId) {
		this._requireHost(hostId);
		const story = this._requireStory();
		if (story.paused)
			return;
		if (story.mode === MODE.WEB) {
			if (story.web.turnEndsAt)
				story.web.turnEndsAt += EXTEND_SECONDS * 1000;
		}
		else if (story.ct.endsAt)
			story.ct.endsAt += EXTEND_SECONDS * 1000;
		this._rearm();
		this._changed();
	}


	/**
	 * Host skips: the current writer (Web) or the current phase (Chat Toys).
	 *
	 * @param {string} hostId
	 */
	skip(hostId) {
		this._requireHost(hostId);
		const story = this._requireStory();
		if (story.mode === MODE.WEB)
			this._webSkip();
		else
			this._ctAdvance();
		this._changed();
	}


	/**
	 * @returns {Object} the running story
	 */
	_requireStory() {
		if (this.st.phase !== PHASE.STORY || !this.st.story)
			throw new RoomError('No story is running.');
		return this.st.story;
	}


	/**
	 * Wrap up the running story: archive it and move to the reveal.
	 */
	_finish() {
		const story = this.st.story;
		if (!story || story.status !== 'active')
			return;
		this._clearTimer();
		story.status = 'finished';
		story.endedAt = this.now();
		story.paused = false;
		if (story.web) {
			story.web.current = null;
			story.web.turnEndsAt = null;
		}
		if (story.ct)
			story.ct.endsAt = null;
		this.st.phase = PHASE.REVEAL;
		this.draft = null;
		this.votes = {};

		if (story.lines.length > 0) {
			const record = this._archiveRecord(story);
			this.hooks.onArchive?.(record);
			this.st.archive.unshift({
				slug: story.slug,
				prompt: story.prompt.text,
				lines: story.lines.length,
				endedAt: story.endedAt,
			});
			this.st.archive = this.st.archive.slice(0, ARCHIVE_LIMIT);
		}
	}


	/**
	 * The standalone record kept for /s/:slug.
	 *
	 * @param {Object} story
	 * @returns {Object}
	 */
	_archiveRecord(story) {
		const writerIds = new Set(story.lines.map((l) => l.playerId));
		return {
			slug: story.slug,
			roomCode: this.st.code,
			mode: story.mode,
			prompt: story.prompt,
			lines: story.lines,
			players: this.st.players
				.filter((p) => writerIds.has(p.id) || story.scores[p.id])
				.map((p) => ({ id: p.id, name: p.name, emoji: p.emoji, color: p.color })),
			scores: story.scores,
			startedAt: story.startedAt,
			endedAt: story.endedAt,
		};
	}


	/**
	 * Append a locked-in line to the story.
	 *
	 * @param {string} playerId
	 * @param {string} text
	 * @param {Object} [extra] - e.g. { votes, label }
	 */
	_pushLine(playerId, text, extra = {}) {
		const p = this.player(playerId);
		this.st.story.lines.push({
			idx: this.st.story.lines.length,
			playerId,
			name: p?.name || '?',
			emoji: p?.emoji || '✏️',
			color: p?.color || '#888888',
			text,
			at: this.now(),
			...extra,
		});
	}


	// =====================================================================
	// Web mode (round-robin)
	// =====================================================================

	/**
	 * Move to the next writer (or finish). Builds a new round when the
	 * current one runs out.
	 */
	_webNext() {
		const story = this.st.story;
		const w = story.web;
		const s = story.settings;

		w.current = null;
		w.turnEndsAt = null;
		this.draft = null;

		const eligible = this.eligibleIds();
		if (eligible.length === 0) {
			this._finish();
			return;
		}

		// fixed-turn-count story already done?
		if (s.endMode === END_MODE.TURNS && w.turnsDone >= s.totalTurns) {
			this._finish();
			return;
		}

		for (let guard = 0; guard < 1000; guard++) {
			w.pos++;
			if (w.pos >= w.order.length) {
				if (s.endMode === END_MODE.ROUNDS && w.round >= s.rounds && !w.finalNext) {
					this._finish();
					return;
				}
				w.round++;
				w.order = buildRound(eligible, {
					shuffle: s.orderMode === ORDER_MODE.SHUFFLE,
					lastWriter: w.lastWriter,
					rng: this.rng,
				});
				w.pos = 0;
			}
			if (eligible.includes(w.order[w.pos]))
				break;
		}

		w.current = w.order[w.pos];
		w.currentSince = this.now();
		w.currentIsFinal = this._webIsFinal();
		if (s.turnTimeout > 0)
			w.turnEndsAt = this.now() + s.turnTimeout * 1000;
		this._rearm();
	}


	/**
	 * Is the turn now starting the last one?
	 *
	 * @returns {boolean}
	 */
	_webIsFinal() {
		const story = this.st.story;
		const w = story.web;
		const s = story.settings;
		if (w.finalNext)
			return true;
		if (s.endMode === END_MODE.TURNS)
			return w.turnsDone >= s.totalTurns - 1;
		if (s.endMode === END_MODE.ROUNDS) {
			const eligible = this.eligibleIds();
			const laterInRound = w.order.slice(w.pos + 1).some((id) => eligible.includes(id));
			return w.round >= s.rounds && !laterInRound;
		}
		return false;
	}


	/**
	 * Who writes after the current writer (for "You're next!").
	 *
	 * @returns {string|null}
	 */
	webUpNext() {
		const story = this.st.story;
		if (!story || story.mode !== MODE.WEB || !story.web.current || story.web.currentIsFinal)
			return null;
		const w = story.web;
		const eligible = this.eligibleIds();
		const rest = w.order.slice(w.pos + 1).filter((id) => eligible.includes(id));
		if (rest.length)
			return rest[0];

		// next round: we can only predict it for fixed order
		if (story.settings.orderMode === ORDER_MODE.FIXED) {
			const next = buildRound(eligible, { shuffle: false, lastWriter: w.current, rng: this.rng });
			return next[0] || null;
		}
		return null;
	}


	/**
	 * Current writer submits their line.
	 *
	 * @param {string} playerId
	 * @param {string} text
	 */
	_webSubmit(playerId, text) {
		const story = this.st.story;
		const w = story.web;
		if (w.current !== playerId)
			throw new RoomError('It\'s not your turn.');
		const clean = cleanText(text, story.settings.maxLineLength);
		if (!clean)
			throw new RoomError('Write something first!');

		const p = this.player(playerId);
		if (p)
			p.skipStreak = 0;
		this._pushLine(playerId, clean);
		w.turnsDone++;
		w.lastWriter = playerId;

		if (w.currentIsFinal)
			this._finish();
		else
			this._webNext();
	}


	/**
	 * Skip the current writer. Skips don't count as turns; a skipped final
	 * turn passes the wrap-up to the next writer. Two skips in a row marks a
	 * player away until they come back.
	 */
	_webSkip() {
		const w = this.st.story.web;
		const p = this.player(w.current);
		if (p) {
			p.skipStreak = (p.skipStreak || 0) + 1;
			if (p.skipStreak >= 2 && this.eligibleIds().length > 1)
				p.status = 'away';
		}
		if (w.currentIsFinal)
			w.finalNext = true;

		// a skipped turn still counts as "just went" for the no-repeat rule
		w.lastWriter = w.current;
		this._webNext();
	}


	/**
	 * The turn clock ran out: submit what they've typed, or skip them.
	 */
	_webTimeout() {
		const w = this.st.story.web;
		const draft = this.draft && this.draft.playerId === w.current ? cleanText(this.draft.text, this.st.story.settings.maxLineLength) : '';
		if (draft)
			this._webSubmit(w.current, draft);
		else
			this._webSkip();
		this._changed();
	}


	// =====================================================================
	// Chat Toys mode (write -> vote -> reveal)
	// =====================================================================

	/**
	 * Start the next Chat Toys turn's Write phase (or finish).
	 */
	_ctBeginTurn() {
		const story = this.st.story;
		const ct = story.ct;
		const s = story.settings;
		const eligible = this.eligibleIds();
		if (eligible.length === 0) {
			this._finish();
			return;
		}

		ct.turn++;
		ct.writers = s.writersMode === WRITERS_MODE.PAIRS
			? nextPair(ct.pair, eligible, { shuffle: s.orderMode === ORDER_MODE.SHUFFLE, rng: this.rng })
			: eligible.slice();
		ct.submissions = {};
		ct.candidates = [];
		ct.winner = null;
		ct.isFinal = ct.finalNext || (ct.totalTurns != null && ct.turn >= ct.totalTurns);
		this.votes = {};
		this._ctSetPhase(CT_PHASE.WRITE, s.writeSeconds);
	}


	/**
	 * Enter a Chat Toys phase with its clock.
	 *
	 * @param {string} phase
	 * @param {number} seconds
	 */
	_ctSetPhase(phase, seconds) {
		const ct = this.st.story.ct;
		ct.phase = phase;
		ct.endsAt = this.st.story.paused ? null : this.now() + seconds * 1000;
		if (this.st.story.paused)
			this.st.story.pausedRemaining = seconds * 1000;
		this._rearm();
	}


	/**
	 * A writer submits (or replaces) their candidate line.
	 *
	 * @param {string} playerId
	 * @param {string} text
	 */
	_ctSubmit(playerId, text) {
		const story = this.st.story;
		const ct = story.ct;
		if (ct.phase !== CT_PHASE.WRITE)
			throw new RoomError('Writing is closed for this turn.');
		if (!ct.writers.includes(playerId))
			throw new RoomError('You\'re not writing this turn.');
		const clean = cleanText(text, story.settings.maxLineLength);
		if (!clean)
			throw new RoomError('Write something first!');
		ct.submissions[playerId] = clean;
		this._ctMaybeAllSubmitted();
	}


	/**
	 * Close writing early once every (still present) writer has submitted.
	 */
	_ctMaybeAllSubmitted() {
		const ct = this.st.story.ct;
		if (ct.phase !== CT_PHASE.WRITE)
			return;
		const eligible = new Set(this.eligibleIds());
		const waiting = ct.writers.filter((id) => eligible.has(id) && !(id in ct.submissions));
		if (waiting.length === 0 && Object.keys(ct.submissions).length > 0)
			this._ctToVote();
	}


	/**
	 * Writing is over: label the candidates and open the vote. With no
	 * candidates the turn is skipped; with one there's nothing to vote on.
	 */
	_ctToVote() {
		const story = this.st.story;
		const ct = story.ct;
		const entries = shuffle(Object.entries(ct.submissions), this.rng);
		ct.candidates = entries.slice(0, CANDIDATE_LABELS.length).map(([playerId, text], i) => ({
			label: CANDIDATE_LABELS[i],
			playerId,
			text,
		}));
		this.votes = {};

		if (ct.candidates.length <= 1) {
			this._ctReveal();
			return;
		}
		this._ctSetPhase(CT_PHASE.VOTE, story.settings.voteSeconds);
	}


	/**
	 * A chat vote arrives from a plugin.
	 *
	 * @param {string} instanceId - which linked chat
	 * @param {string} voter - stable per-viewer key within that chat
	 * @param {string} choice - raw letter as typed; normalized here
	 * @returns {boolean} whether the vote counted
	 */
	vote(instanceId, voter, choice) {
		const story = this.st.story;
		if (this.st.phase !== PHASE.STORY || story?.mode !== MODE.CHATTOYS || story.ct.phase !== CT_PHASE.VOTE || story.paused)
			return false;
		if (!this.plugins.has(instanceId))
			return false;
		const label = normalizeVoteChoice(choice);
		if (!label || !story.ct.candidates.some((c) => c.label === label))
			return false;
		const key = String(voter ?? '').slice(0, 80);
		if (!key)
			return false;

		this.votes[instanceId] = this.votes[instanceId] || {};
		this.votes[instanceId][key] = label;
		this._changed(true);
		return true;
	}


	/**
	 * Current vote standings.
	 *
	 * @returns {{ counts: Object, scores: Object, weighting: string, voters: number }}
	 */
	tally() {
		const story = this.st.story;
		const labels = story?.ct?.candidates.map((c) => c.label) || [];
		const weighting = story?.settings.voteWeighting || 'raw';
		const counts = countVotes(this.votes, labels);
		return {
			counts,
			scores: weightedScores(this.votes, labels, weighting),
			weighting,
			voters: Object.values(counts).reduce((a, b) => a + b, 0),
		};
	}


	/**
	 * Voting's over: pick the winner, lock its line, update scores.
	 */
	_ctReveal() {
		const story = this.st.story;
		const ct = story.ct;

		if (ct.candidates.length === 0)
			ct.winner = { label: null, playerId: null, nobodyWrote: true };
		else {
			const { counts, scores } = this.tally();
			const pick = ct.candidates.length === 1
				? { label: ct.candidates[0].label, tie: false, noVotes: false, only: true }
				: pickWinner(scores, this.rng);
			const win = ct.candidates.find((c) => c.label === pick.label);

			for (const c of ct.candidates) {
				const sc = story.scores[c.playerId] || (story.scores[c.playerId] = { lines: 0, votes: 0 });
				sc.votes += counts[c.label] || 0;
			}
			story.scores[win.playerId].lines++;

			ct.winner = {
				label: win.label,
				playerId: win.playerId,
				tie: pick.tie,
				noVotes: pick.noVotes,
				only: !!pick.only,
				counts,
				scores,
			};
			this._pushLine(win.playerId, win.text, { votes: counts[win.label] || 0, label: win.label });
		}

		this._ctSetPhase(CT_PHASE.REVEAL, story.settings.revealSeconds);
	}


	/**
	 * Move a Chat Toys turn to its next phase (timer or host skip).
	 */
	_ctAdvance() {
		const story = this.st.story;
		const ct = story.ct;
		if (ct.phase === CT_PHASE.WRITE)
			this._ctToVote();
		else if (ct.phase === CT_PHASE.VOTE)
			this._ctReveal();
		else if (ct.isFinal)
			this._finish();
		else
			this._ctBeginTurn();
	}


	// =====================================================================
	// Submitting + live typing (both modes)
	// =====================================================================

	/**
	 * A player submits a line (Web) or a candidate (Chat Toys).
	 *
	 * @param {string} playerId
	 * @param {string} text
	 */
	submit(playerId, text) {
		const story = this._requireStory();
		if (story.paused)
			throw new RoomError('The game is paused.');
		if (story.mode === MODE.WEB)
			this._webSubmit(playerId, text);
		else
			this._ctSubmit(playerId, text);
		this._changed();
	}


	/**
	 * Live typing from the current writer (Web mode). Stored so a timeout
	 * can submit it; relayed to widgets only when liveTyping is on.
	 *
	 * @param {string} playerId
	 * @param {string} text
	 */
	setDraft(playerId, text) {
		const story = this.st.story;
		if (this.st.phase !== PHASE.STORY || story?.mode !== MODE.WEB || story.web.current !== playerId)
			return;
		this.draft = { playerId, text: String(text ?? '').slice(0, story.settings.maxLineLength) };
		this.hooks.onDraft?.(this, this.draft);
	}


	// =====================================================================
	// Timer
	// =====================================================================

	/** Cancel the pending timeout, if any. */
	_clearTimer() {
		if (this._timer) {
			clearTimeout(this._timer);
			this._timer = null;
		}
	}


	/**
	 * Re-create the one pending timeout from the state.
	 */
	_rearm() {
		this._clearTimer();
		const story = this.st.story;
		if (this.st.phase !== PHASE.STORY || !story || story.paused)
			return;

		let at = null;
		let fire = null;
		if (story.mode === MODE.WEB && story.web.turnEndsAt) {
			at = story.web.turnEndsAt;
			fire = () => this._webTimeout();
		}
		else if (story.mode === MODE.CHATTOYS && story.ct.endsAt) {
			at = story.ct.endsAt;
			fire = () => {
				this._ctAdvance();
				this._changed();
			};
		}
		if (!fire)
			return;

		this._timer = setTimeout(() => {
			this._timer = null;
			try {
				fire();
			}
			catch (e) {
				console.error(`[room ${this.code}] timer failed:`, e);
			}
		}, Math.max(0, at - this.now()));
		this._timer.unref?.();
	}


	/** Stop timers (room unloaded). */
	dispose() {
		this._clearTimer();
	}
}
