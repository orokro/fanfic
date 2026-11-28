/*
	storage.js
	----------

	localStorage helpers: per-room player tokens (so a refresh puts you back
	in your seat), your last display name, and small UI preferences. All
	reads and writes are wrapped because storage can throw (private mode,
	quota, some embedded browsers).
*/

const TOKENS_KEY = 'fanfic.tokens';
const NAME_KEY = 'fanfic.name';
const PREFS_KEY = 'fanfic.prefs';


/**
 * @param {string} key
 * @param {*} fallback
 * @returns {*}
 */
function readJSON(key, fallback) {
	try {
		const raw = localStorage.getItem(key);
		return raw ? JSON.parse(raw) : fallback;
	}
	catch {
		return fallback;
	}
}


/**
 * @param {string} key
 * @param {*} value
 */
function writeJSON(key, value) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	}
	catch {
		// storage unavailable; the app still works, you just won't auto-rejoin
	}
}


/**
 * Saved player token for a room.
 *
 * @param {string} code
 * @returns {string|null}
 */
export function getToken(code) {
	return readJSON(TOKENS_KEY, {})[code] || null;
}


/**
 * @param {string} code
 * @param {string} token
 */
export function setToken(code, token) {
	const all = readJSON(TOKENS_KEY, {});
	all[code] = token;

	// keep the 30 most recent rooms
	const entries = Object.entries(all);
	writeJSON(TOKENS_KEY, Object.fromEntries(entries.slice(-30)));
}


/**
 * @param {string} code
 */
export function clearToken(code) {
	const all = readJSON(TOKENS_KEY, {});
	delete all[code];
	writeJSON(TOKENS_KEY, all);
}


/** @returns {string} */
export function getName() {
	try {
		return localStorage.getItem(NAME_KEY) || '';
	}
	catch {
		return '';
	}
}


/** @param {string} name */
export function setName(name) {
	try {
		localStorage.setItem(NAME_KEY, name);
	}
	catch {
		// ignore
	}
}


/**
 * A UI preference.
 *
 * @param {string} key
 * @param {*} fallback
 * @returns {*}
 */
export function getPref(key, fallback) {
	const prefs = readJSON(PREFS_KEY, {});
	return key in prefs ? prefs[key] : fallback;
}


/**
 * @param {string} key
 * @param {*} value
 */
export function setPref(key, value) {
	const prefs = readJSON(PREFS_KEY, {});
	prefs[key] = value;
	writeJSON(PREFS_KEY, prefs);
}
