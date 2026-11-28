/*
	settings.js
	-----------

	Room settings: defaults, limits, and a sanitizer. Shared so the website's
	settings panel shows the same limits the server enforces. The server is
	the authority: whatever a client sends goes through sanitizeSettings().
*/

import { MODE } from './protocol.js';

/**
 * How a story ends.
 * @enum {string}
 */
export const END_MODE = {
	ROUNDS: 'rounds',
	TURNS: 'turns',
	MANUAL: 'manual',
};


/**
 * Turn order in Web mode.
 * @enum {string}
 */
export const ORDER_MODE = {
	FIXED: 'fixed',
	SHUFFLE: 'shuffle',
};


/**
 * Who writes each turn in Chat Toys mode.
 * @enum {string}
 */
export const WRITERS_MODE = {
	EVERYONE: 'everyone',
	PAIRS: 'pairs',
};


/**
 * How votes from several connected chats are combined.
 * @enum {string}
 */
export const WEIGHT_MODE = {
	RAW: 'raw',
	EQUAL: 'equal',
};


/**
 * Every room setting with its default and limits.
 * type: 'enum' | 'int' | 'bool'
 *
 * @type {Object<string, Object>}
 */
export const SETTINGS_SCHEMA = {
	mode:            { type: 'enum', values: Object.values(MODE),         default: MODE.WEB },
	endMode:         { type: 'enum', values: Object.values(END_MODE),     default: END_MODE.ROUNDS },
	rounds:          { type: 'int',  min: 1,  max: 20,  default: 3 },
	totalTurns:      { type: 'int',  min: 1,  max: 200, default: 12 },
	orderMode:       { type: 'enum', values: Object.values(ORDER_MODE),   default: ORDER_MODE.FIXED },
	liveTyping:      { type: 'bool', default: true },
	maxLineLength:   { type: 'int',  min: 40, max: 500, default: 200 },
	turnTimeout:     { type: 'int',  min: 0,  max: 600, default: 0 },

	writersMode:     { type: 'enum', values: Object.values(WRITERS_MODE), default: WRITERS_MODE.EVERYONE },
	writeSeconds:    { type: 'int',  min: 15, max: 300, default: 75 },
	voteSeconds:     { type: 'int',  min: 10, max: 180, default: 30 },
	revealSeconds:   { type: 'int',  min: 3,  max: 30,  default: 6 },
	hideAuthors:     { type: 'bool', default: true },
	voteWeighting:   { type: 'enum', values: Object.values(WEIGHT_MODE),  default: WEIGHT_MODE.RAW },
	allowBareVotes:  { type: 'bool', default: true },
};


/**
 * A fresh settings object with every default filled in.
 *
 * @returns {Object}
 */
export function defaultSettings() {
	const out = {};
	for (const [key, def] of Object.entries(SETTINGS_SCHEMA))
		out[key] = def.default;
	return out;
}


/**
 * Merge an incoming partial settings object onto a base, clamping and
 * type-checking every field. Unknown keys are dropped; bad values keep the
 * base value.
 *
 * @param {Object} incoming - partial settings from a client
 * @param {Object} [base] - current settings (defaults if omitted)
 * @returns {Object} a new, valid settings object
 */
export function sanitizeSettings(incoming, base = defaultSettings()) {
	const out = { ...defaultSettings(), ...base };
	if (!incoming || typeof incoming !== 'object')
		return out;

	for (const [key, def] of Object.entries(SETTINGS_SCHEMA)) {
		if (!(key in incoming))
			continue;
		const v = incoming[key];

		if (def.type === 'enum' && def.values.includes(v))
			out[key] = v;

		else if (def.type === 'bool' && typeof v === 'boolean')
			out[key] = v;

		else if (def.type === 'int') {
			const n = Math.round(Number(v));
			if (Number.isFinite(n))
				out[key] = Math.min(def.max, Math.max(def.min, n));
		}
	}
	return out;
}
