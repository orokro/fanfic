/*
	headless.js
	-----------

	The Fanfic Collab plugin's brain. Runs in Chat-Toys' hidden headless
	iframe (window.CT is injected by the app) and:

	  - holds the one socket to the fanfic server, linked to the room in the
	    plugin settings (code + password)
	  - turns !sentence X (and bare-letter chat, if the room allows it) into
	    votes, and !prompt into chat prompts
	  - mirrors the room view into CT.state so the widgets can draw it
	  - posts short game updates in chat (optional)

	Bundled with socket.io-client by scripts/build-plugin.js into
	plugin/src/headless.js.
*/

import { io } from 'socket.io-client';
import { C2S, S2C, normalizeVoteChoice } from '../../shared/protocol.js';

/** Most CT.state writes per second for the view. */
const VIEW_RATE_MS = 200;

/** Most CT.state writes per second for live typing. */
const DRAFT_RATE_MS = 150;

let settings = {};
let socket = null;
let linkKey = '';
let view = null;
let lastAnnounce = {};

/** Random per-session id for this chat (votes are grouped by it). */
const instanceId = `ct-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;


// =====================================================================
// CT.state helpers (throttled)
// =====================================================================

/**
 * A setter that writes at most once per `ms`, always ending on the latest value.
 *
 * @param {string} key - CT.state key
 * @param {number} ms
 * @returns {Function} (value) => void
 */
function throttledState(key, ms) {
	let timer = null;
	let pending;
	let hasPending = false;
	return (value) => {
		pending = value;
		hasPending = true;
		if (timer)
			return;
		CT.state.set(key, pending);
		hasPending = false;
		timer = setTimeout(function flush() {
			timer = null;
			if (hasPending) {
				CT.state.set(key, pending);
				hasPending = false;
				timer = setTimeout(flush, ms);
			}
		}, ms);
	};
}

const setView = throttledState('view', VIEW_RATE_MS);
const setDraft = throttledState('draft', DRAFT_RATE_MS);

/**
 * Connection status for the widgets: { state, message }.
 *
 * @param {string} state - 'off' | 'connecting' | 'linked' | 'error'
 * @param {string} [message]
 */
function setStatus(state, message = '') {
	CT.state.set('status', { state, message, at: Date.now() });
	if (state === 'error')
		CT.log(`[fanfic] ${message}`);
}


// =====================================================================
// Connection
// =====================================================================

/**
 * The server URL from settings, trimmed.
 *
 * @returns {string}
 */
function serverUrl() {
	return String(settings.serverUrl || 'https://fanfic.reallyserious.business').trim().replace(/\/+$/, '');
}


/**
 * Room code from settings, cleaned up the way the server expects.
 *
 * @returns {string}
 */
function roomCode() {
	return String(settings.roomCode || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
}


/**
 * (Re)connect if the link settings changed (or when forced).
 *
 * @param {boolean} [force=false]
 */
function connect(force = false) {
	const code = roomCode();
	const password = String(settings.roomPassword || '').trim();
	const key = [serverUrl(), code, password, settings.channelName, settings.playerName].join('|');
	if (!force && key === linkKey && socket)
		return;
	linkKey = key;

	if (socket) {
		socket.close();
		socket = null;
	}
	view = null;
	setView(null);

	if (code.length !== 5 || !password) {
		setStatus('off', 'Add the room code and password in the plugin settings.');
		return;
	}

	setStatus('connecting', `Connecting to room ${code}…`);
	socket = io(serverUrl(), { transports: ['websocket'], reconnectionDelayMax: 8000 });

	socket.on('connect', () => {
		socket.emit(C2S.PLUGIN_JOIN, {
			code,
			password,
			instanceId,
			channel: String(settings.channelName || '').trim() || 'chat',
			playerName: String(settings.playerName || '').trim(),
		}, (res) => {
			if (res && res.ok)
				setStatus('linked', `Linked to room ${code}`);
			else
				setStatus('error', (res && res.error) || 'Couldn\'t link to the room.');
		});
	});

	socket.on('connect_error', (e) => setStatus('error', `Can't reach ${serverUrl()} (${e && e.message ? e.message : 'network error'})`));
	socket.on('disconnect', () => setStatus('connecting', 'Connection lost, reconnecting…'));

	socket.on(S2C.VIEW, (v) => {
		const prev = view;
		view = v;
		setView(v);
		announce(prev, v);
	});

	socket.on(S2C.DRAFT, (d) => {
		if (typeof d.text === 'string')
			setDraft(d);
	});
}


/**
 * Emit and await the ack.
 *
 * @param {string} event
 * @param {Object} payload
 * @returns {Promise<Object>}
 */
function emit(event, payload) {
	return new Promise((resolve) => {
		if (!socket || !socket.connected) {
			resolve({ ok: false, error: 'Not linked to a room right now.' });
			return;
		}
		const t = setTimeout(() => resolve({ ok: false, error: 'The server didn\'t answer.' }), 6000);
		socket.emit(event, payload, (res) => {
			clearTimeout(t);
			resolve(res || { ok: false });
		});
	});
}


// =====================================================================
// Votes + prompts
// =====================================================================

/**
 * Is a Chat Toys vote open right now?
 *
 * @returns {boolean}
 */
function voteOpen() {
	return !!(view && view.phase === 'story' && view.story && view.story.ct && view.story.ct.phase === 'vote' && !view.story.paused);
}


/**
 * Labels in play this vote.
 *
 * @returns {Array<string>}
 */
function labelsInPlay() {
	return voteOpen() ? view.story.ct.candidates.map((c) => c.label) : [];
}


/**
 * A stable per-viewer key for votes.
 *
 * @param {Object} user - { id, displayName } or a chat message { userId, user, platform }
 * @returns {string}
 */
function voterKey(user) {
	const id = user.id || user.userId || user.displayName || user.user || '';
	return `${user.platform || 'chat'}:${id}`;
}


// !sentence B
CT.onCommand(async ({ command, user, params, accept, reject }) => {
	const key = String(command || '').split('__').pop();

	if (key === 'sentence') {
		if (!voteOpen()) {
			reject('No vote is running right now.');
			return;
		}
		const choice = normalizeVoteChoice(params && params.choice);
		if (!choice || !labelsInPlay().includes(choice)) {
			reject(`Vote with one of: ${labelsInPlay().join(', ')}`);
			return;
		}
		const res = await emit(C2S.VOTE, { voter: voterKey(user || {}), choice });
		if (res.ok && res.counted)
			accept();
		else
			reject(res.error || 'That vote didn\'t count.');
		return;
	}

	if (key === 'prompt') {
		if (!settings.allowPrompts) {
			reject('Prompts from chat are off.');
			return;
		}
		if (!view || view.phase !== 'lobby') {
			reject('Prompts open again after this story.');
			return;
		}
		const res = await emit(C2S.PROMPT_ADD_CHAT, {
			text: String((params && params.text) || ''),
			author: (user && user.displayName) || 'viewer',
		});
		if (res.ok)
			accept();
		else
			reject(res.error || 'Couldn\'t add that prompt.');
		return;
	}

	reject('Unknown command.');
});


// bare-letter votes ("b", "B!", "(b)"): only while a vote is open,
// only if the room allows it, only for letters in play
CT.onChat((msg) => {
	if (!voteOpen() || !(view.settings && view.settings.allowBareVotes))
		return;
	const text = String((msg && msg.text) || '');
	if (text.length > 6 || text.trim().startsWith('!'))
		return;
	const choice = normalizeVoteChoice(text);
	if (!choice || !labelsInPlay().includes(choice))
		return;
	emit(C2S.VOTE, { voter: voterKey(msg), choice });
});


// =====================================================================
// Chat announcements
// =====================================================================

/**
 * Send one system chat line, if enabled.
 *
 * @param {string} text
 */
function say(text) {
	if (settings.announceInChat)
		CT.chat.send(text).catch(() => {});
}


/**
 * Post a line on the transitions chat cares about. Each announcement fires
 * once per story / turn (keyed), even though views arrive many times.
 *
 * @param {Object|null} prev - previous view
 * @param {Object} next - new view
 */
function announce(prev, next) {
	if (!prev)
		return;

	const story = next.story;
	const once = (key, fn) => {
		if (lastAnnounce[key])
			return;
		lastAnnounce[key] = true;
		fn();
	};

	if (next.phase === 'lobby' && prev.phase !== 'lobby') {
		lastAnnounce = {};
		if (settings.allowPrompts)
			say(`💡 Suggest a prompt for the next story: !${CT.commandWord('prompt')} your idea`);
		return;
	}

	if (!story)
		return;

	if (next.phase === 'story' && prev.phase !== 'story')
		once(`start-${story.slug}`, () => say(`✏️ A new story begins: "${story.prompt.text}"`));

	const ct = story.ct;
	if (next.phase === 'story' && ct) {
		if (ct.phase === 'vote')
			once(`vote-${story.slug}-${ct.turn}`, () => {
				const labels = ct.candidates.map((c) => c.label);
				const range = labels.length > 1 ? `${labels[0]}-${labels[labels.length - 1]}` : labels[0];
				const bare = next.settings && next.settings.allowBareVotes ? ' (or just type the letter)' : '';
				say(`🗳️ Vote for the next line! !${CT.commandWord('sentence')} ${range}${bare}`);
			});
		if (ct.phase === 'reveal' && ct.winner && ct.winner.label)
			once(`win-${story.slug}-${ct.turn}`, () => {
				const line = story.lines[story.lines.length - 1];
				if (line)
					say(`🏆 Line ${ct.winner.label} wins (${line.name}): "${line.text}"`);
			});
	}

	if (next.phase === 'reveal' && prev.phase !== 'reveal')
		once(`done-${story.slug}`, () => say(`📖 The story is finished! Read it: ${serverUrl()}/s/${story.slug}`));
}


// =====================================================================
// Lifecycle
// =====================================================================

CT.onLoad(({ settings: s }) => {
	settings = s || {};
	connect();
});

CT.onSettingsChange((s) => {
	settings = s || {};
	connect();
});

CT.onAction('reconnect', () => connect(true));
