/*
	views.js
	--------

	What each kind of client is allowed to see. The server never broadcasts
	the raw room: every socket gets a view built here for its role.

	  player  The game's secret lives here. During a Web-mode story a player
	          only ever receives the prompt (public anyway) and the one line
	          handed to them, only while it's their turn. Earlier lines never
	          reach their browser until the reveal.
	  widget  Everything: the whole story, live typing, votes, scores.
	  plugin  The widget view plus this chat's own link status.

	Secrets: the password goes to players (they're already in); the view
	key only to the host (it unlocks the full story via the widget URL).
*/

import { PHASE, MODE, CT_PHASE } from '../../shared/protocol.js';
import { plannedTurns } from './schedule.js';

/**
 * Public info about each member.
 *
 * @param {import('./Room.js').Room} room
 * @returns {Array<Object>}
 */
function publicPlayers(room) {
	const linked = new Set();
	for (const plugin of room.plugins.values()) {
		const p = room.pluginPlayer(plugin);
		if (p)
			linked.add(p.id);
	}
	return room.members().map((p) => ({
		id: p.id,
		name: p.name,
		emoji: p.emoji,
		color: p.color,
		isHost: !!p.isHost,
		status: p.status,
		connected: room.isConnected(p.id),
		chatLinked: linked.has(p.id),
	}));
}


/**
 * Linked chats, for the "2 chats linked" badge.
 *
 * @param {import('./Room.js').Room} room
 * @returns {Array<Object>}
 */
function linkedChats(room) {
	return [...room.plugins.values()].map((p) => ({
		channel: p.channel,
		playerName: room.pluginPlayer(p)?.name || null,
	}));
}


/**
 * Prompt list as clients see it.
 *
 * @param {import('./Room.js').Room} room
 * @returns {Array<Object>}
 */
function promptList(room) {
	return room.st.prompts.map((pr) => ({
		id: pr.id,
		text: pr.text,
		author: pr.author,
		source: pr.source,
		channel: pr.channel || null,
		playerId: pr.playerId || null,
		used: !!pr.usedIn,
	}));
}


/**
 * Scores with display info attached, best first.
 *
 * @param {import('./Room.js').Room} room
 * @param {Object} story
 * @returns {Array<Object>}
 */
function scoreboard(room, story) {
	return Object.entries(story.scores || {})
		.map(([playerId, sc]) => {
			const p = room.player(playerId);
			return {
				playerId,
				name: p?.name || '?',
				emoji: p?.emoji || '✏️',
				color: p?.color || '#888',
				lines: sc.lines,
				votes: sc.votes,
			};
		})
		.sort((a, b) => (b.lines - a.lines) || (b.votes - a.votes));
}


/**
 * Author display info for a player id.
 *
 * @param {import('./Room.js').Room} room
 * @param {string} playerId
 * @returns {Object}
 */
function author(room, playerId) {
	const p = room.player(playerId);
	return { id: playerId, name: p?.name || '?', emoji: p?.emoji || '✏️', color: p?.color || '#888' };
}


/**
 * Chat Toys turn state. `full` = widget / plugin (sees everything);
 * otherwise built for one player.
 *
 * @param {import('./Room.js').Room} room
 * @param {Object} story
 * @param {Object} opts - { full: boolean, me?: string }
 * @returns {Object}
 */
function ctState(room, story, { full, me }) {
	const ct = story.ct;
	const showAuthors = ct.phase === CT_PHASE.REVEAL || !story.settings.hideAuthors;
	const showVotes = ct.phase === CT_PHASE.VOTE || ct.phase === CT_PHASE.REVEAL;
	const last = story.lines[story.lines.length - 1];

	const out = {
		turn: ct.turn,
		totalTurns: ct.totalTurns,
		phase: ct.phase,
		endsAt: ct.endsAt,
		isFinal: ct.isFinal,
		finalNext: ct.finalNext,
		writers: ct.writers.map((id) => author(room, id)),
		submitted: Object.keys(ct.submissions),
		lastLine: last ? { text: last.text, isPrompt: false } : { text: story.prompt.text, isPrompt: true },
		candidates: showVotes ? ct.candidates.map((c) => ({
			label: c.label,
			text: c.text,
			mine: c.playerId === me,
			author: showAuthors ? author(room, c.playerId) : null,
		})) : [],
		tally: showVotes ? room.tally() : null,
		winner: ct.phase === CT_PHASE.REVEAL ? ct.winner : null,
	};

	if (!full) {
		out.amWriter = ct.writers.includes(me);
		out.myText = ct.submissions[me] || '';
	}
	return out;
}


/**
 * Web-mode turn state (safe for everyone: names and counters only).
 *
 * @param {import('./Room.js').Room} room
 * @param {Object} story
 * @returns {Object}
 */
function webState(room, story) {
	const w = story.web;
	return {
		current: w.current ? author(room, w.current) : null,
		currentSince: w.currentSince,
		currentIsFinal: w.currentIsFinal,
		upNext: room.webUpNext(),
		round: w.round,
		turnsDone: w.turnsDone,
		planned: plannedTurns(story.settings, room.eligibleIds().length, MODE.WEB),
		turnEndsAt: w.turnEndsAt,
		finalNext: w.finalNext,
	};
}


/**
 * Fields every view of a story shares.
 *
 * @param {Object} story
 * @returns {Object}
 */
function storyBase(story) {
	return {
		slug: story.slug,
		mode: story.mode,
		status: story.status,
		paused: story.paused,
		startedAt: story.startedAt,
		endedAt: story.endedAt,
		lineCount: story.lines.length,
	};
}


/**
 * The story as one player may see it.
 *
 * @param {import('./Room.js').Room} room
 * @param {string} me - player id
 * @returns {Object|null}
 */
function storyForPlayer(room, me) {
	const story = room.st.story;
	if (!story)
		return null;

	const out = storyBase(story);

	// the prompt isn't secret (everyone saw it in the lobby); players keep
	// it on screen the whole story as context
	out.prompt = story.prompt;

	// the reveal: everything
	if (room.st.phase === PHASE.REVEAL || story.status !== 'active') {
		out.lines = story.lines;
		out.scores = scoreboard(room, story);
		return out;
	}

	if (story.mode === MODE.WEB) {
		out.web = webState(room, story);

		// the secret: only the current writer gets text, and only the one line
		if (story.web.current === me) {
			const last = story.lines[story.lines.length - 1];
			out.handoff = last
				? { kind: 'line', text: last.text }
				: { kind: 'prompt', text: story.prompt.text };
		}
	}
	else {
		out.ct = ctState(room, story, { full: false, me });
		out.scores = scoreboard(room, story);
	}
	return out;
}


/**
 * The whole story (widgets and plugins).
 *
 * @param {import('./Room.js').Room} room
 * @returns {Object|null}
 */
function storyFull(room) {
	const story = room.st.story;
	if (!story)
		return null;
	const out = storyBase(story);
	out.prompt = story.prompt;
	out.lines = story.lines;
	out.scores = scoreboard(room, story);
	if (story.status === 'active') {
		if (story.mode === MODE.WEB)
			out.web = webState(room, story);
		else
			out.ct = ctState(room, story, { full: true });
	}
	return out;
}


/**
 * View for one player.
 *
 * @param {import('./Room.js').Room} room
 * @param {string} playerId
 * @returns {Object}
 */
export function playerView(room, playerId) {
	const me = room.player(playerId);
	const st = room.st;
	return {
		role: 'player',
		code: st.code,
		phase: st.phase,
		serverNow: room.now(),
		me: me ? { id: me.id, name: me.name, emoji: me.emoji, color: me.color, isHost: !!me.isHost, status: me.status } : null,
		password: st.password,
		viewKey: me?.isHost ? st.viewKey : null,
		players: publicPlayers(room),
		chats: linkedChats(room),
		prompts: promptList(room),
		settings: st.settings,
		archive: st.archive,
		story: storyForPlayer(room, playerId),
	};
}


/**
 * View for an OBS widget.
 *
 * @param {import('./Room.js').Room} room
 * @returns {Object}
 */
export function widgetView(room) {
	const st = room.st;
	return {
		role: 'widget',
		code: st.code,
		phase: st.phase,
		serverNow: room.now(),
		players: publicPlayers(room),
		chats: linkedChats(room),
		prompts: st.phase === PHASE.LOBBY ? promptList(room).filter((p) => !p.used) : [],
		settings: {
			mode: st.settings.mode,
			liveTyping: st.settings.liveTyping,
			allowBareVotes: st.settings.allowBareVotes,
			writeSeconds: st.settings.writeSeconds,
			voteSeconds: st.settings.voteSeconds,
			revealSeconds: st.settings.revealSeconds,
		},
		story: storyFull(room),
		draft: st.settings.liveTyping && room.draft ? room.draft : null,
	};
}


/**
 * View for a Chat-Toys plugin instance.
 *
 * @param {import('./Room.js').Room} room
 * @param {string} instanceId
 * @returns {Object}
 */
export function pluginView(room, instanceId) {
	const view = widgetView(room);
	const plugin = room.plugins.get(instanceId);
	const linkedPlayer = room.pluginPlayer(plugin);
	view.role = 'plugin';
	view.link = {
		instanceId,
		channel: plugin?.channel || null,
		playerName: plugin?.playerName || null,
		playerId: linkedPlayer?.id || null,
	};
	return view;
}
