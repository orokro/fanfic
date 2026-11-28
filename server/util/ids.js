/*
	ids.js
	------

	Random identifiers: room codes, passwords, view keys, player tokens and
	story slugs. All use crypto.randomInt / randomBytes, never Math.random.
*/

import crypto from 'node:crypto';

/** Room code letters: no I or O, so nothing reads as 1 or 0 on stream. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Letters + digits for slugs and ids. */
const B62 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Short, friendly words for room passwords. */
const WORDS = [
	'taco', 'moon', 'pixel', 'otter', 'comet', 'mango', 'ninja', 'waffle', 'cactus', 'goblin',
	'llama', 'rocket', 'pickle', 'disco', 'toast', 'koala', 'banjo', 'nacho', 'wizard', 'turnip',
	'yeti', 'bagel', 'panda', 'sushi', 'kazoo', 'robot', 'donut', 'gecko', 'noodle', 'lemon',
	'pirate', 'tuba', 'zebra', 'muffin', 'squid', 'cobra', 'jelly', 'hippo', 'pretzel', 'quokka',
	'walrus', 'cookie', 'dragon', 'fudge', 'igloo', 'lava', 'nugget', 'orbit', 'puffin', 'raven',
];


/**
 * Random string from an alphabet.
 *
 * @param {string} alphabet - characters to draw from
 * @param {number} length - result length
 * @returns {string}
 */
function randomFrom(alphabet, length) {
	let out = '';
	for (let i = 0; i < length; i++)
		out += alphabet[crypto.randomInt(alphabet.length)];
	return out;
}


/**
 * A 5-letter room code like "BLAMO".
 *
 * @returns {string}
 */
export function roomCode() {
	return randomFrom(CODE_ALPHABET, 5);
}


/**
 * A room password like "taco-otter-42".
 *
 * @returns {string}
 */
export function roomPassword() {
	const a = WORDS[crypto.randomInt(WORDS.length)];
	let b = WORDS[crypto.randomInt(WORDS.length)];
	while (b === a)
		b = WORDS[crypto.randomInt(WORDS.length)];
	return `${a}-${b}-${crypto.randomInt(10, 100)}`;
}


/**
 * Secret key for OBS widget URLs.
 *
 * @returns {string}
 */
export function viewKey() {
	return crypto.randomBytes(9).toString('base64url');
}


/**
 * Player reconnect token (stored client-side, hashed server-side).
 *
 * @returns {string}
 */
export function playerToken() {
	return crypto.randomBytes(24).toString('base64url');
}


/**
 * SHA-256 hex of a token.
 *
 * @param {string} token
 * @returns {string}
 */
export function hashToken(token) {
	return crypto.createHash('sha256').update(String(token)).digest('hex');
}


/**
 * Short id for players, prompts and stories.
 *
 * @param {number} [length=8]
 * @returns {string}
 */
export function shortId(length = 8) {
	return randomFrom(B62, length);
}


/**
 * Constant-time string compare (for passwords and keys).
 *
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function safeEqual(a, b) {
	const ba = Buffer.from(String(a ?? ''));
	const bb = Buffer.from(String(b ?? ''));
	return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}


/**
 * Uniform random integer in [0, n).
 *
 * @param {number} n
 * @returns {number}
 */
export function randInt(n) {
	return crypto.randomInt(n);
}
