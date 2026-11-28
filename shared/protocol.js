/*
	protocol.js
	-----------

	Shared constants for the fanfic socket protocol, imported by the server,
	the website, the OBS widget and the Chat-Toys plugin build. Keeping event
	names in one place means a typo is an import error instead of a silent
	no-op.

	Roles: every socket joins exactly one role in one room.
	  player  - a streamer in the room (website)
	  widget  - an OBS browser source (website widget page)
	  plugin  - a Chat-Toys plugin instance (headless script)
*/

/**
 * Socket roles.
 * @enum {string}
 */
export const ROLE = {
	PLAYER: 'player',
	WIDGET: 'widget',
	PLUGIN: 'plugin',
};


/**
 * Room phases.
 * @enum {string}
 */
export const PHASE = {
	LOBBY: 'lobby',
	STORY: 'story',
	REVEAL: 'reveal',
};


/**
 * Game modes.
 * @enum {string}
 */
export const MODE = {
	WEB: 'web',
	CHATTOYS: 'chattoys',
};


/**
 * Chat Toys mode turn phases.
 * @enum {string}
 */
export const CT_PHASE = {
	WRITE: 'write',
	VOTE: 'vote',
	REVEAL: 'reveal',
};


/**
 * Client -> server events.
 * @enum {string}
 */
export const C2S = {
	PLAYER_JOIN: 'player:join',
	WIDGET_JOIN: 'widget:join',
	PLUGIN_JOIN: 'plugin:join',

	PROFILE: 'player:profile',
	LEAVE: 'player:leave',

	PROMPT_ADD: 'prompt:add',
	PROMPT_REMOVE: 'prompt:remove',
	PROMPT_ADD_CHAT: 'prompt:addChat',

	HOST_SETTINGS: 'host:settings',
	HOST_REORDER: 'host:reorder',
	HOST_KICK: 'host:kick',
	HOST_TRANSFER: 'host:transfer',
	HOST_START: 'host:start',
	HOST_SKIP: 'host:skip',
	HOST_FINAL_NEXT: 'host:finalNext',
	HOST_EXTEND: 'host:extend',
	HOST_PAUSE: 'host:pause',
	HOST_END: 'host:end',
	HOST_LOBBY: 'host:lobby',

	TURN_DRAFT: 'turn:draft',
	TURN_SUBMIT: 'turn:submit',

	VOTE: 'vote',
};


/**
 * Server -> client events.
 * @enum {string}
 */
export const S2C = {
	VIEW: 'view',
	DRAFT: 'draft',
	TALLY: 'tally',
	KICKED: 'kicked',
	TOAST: 'toast',
};


/**
 * Letters used to label Chat Toys candidates.
 * @type {Array<string>}
 */
export const CANDIDATE_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];


/**
 * Clean up a vote choice typed in chat so "b", "B!", "(b)" and '"B"' all
 * mean B. Returns null when what's left isn't a single letter A-H.
 *
 * Used by the plugin before sending and by the server again on receipt,
 * so a client that forgets to normalize still works.
 *
 * @param {*} raw - whatever chat typed after the command (or the whole message)
 * @returns {string|null} 'A'..'H' or null
 */
export function normalizeVoteChoice(raw) {
	if (typeof raw !== 'string')
		return null;
	const cleaned = raw
		.trim()
		.replace(/^[\s"'`([{<*_~.!?,:;-]+/, '')
		.replace(/[\s"'`)\]}>*_~.!?,:;-]+$/, '')
		.toUpperCase();
	return /^[A-H]$/.test(cleaned) ? cleaned : null;
}
