/*
	config.js
	---------

	Reads settings from the environment (and .env, via dotenv). Everything has
	a sensible default so `npm start` works on a fresh clone.
*/

import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Absolute path to the repo root. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');


/**
 * Parse an integer env var with a fallback.
 *
 * @param {string} name - env var name
 * @param {number} fallback - value when unset or invalid
 * @returns {number}
 */
function intEnv(name, fallback) {
	const n = parseInt(process.env[name], 10);
	return Number.isFinite(n) ? n : fallback;
}


/**
 * Resolved app configuration.
 * @type {Object}
 */
export const config = {

	/** Port the Node server listens on (Apache proxies to it). */
	port: intEnv('PORT', 3070),

	/** Interface to bind; loopback by default since Apache sits in front. */
	host: process.env.HOST || '127.0.0.1',

	/** Public URL, used when building widget / share links. */
	publicUrl: (process.env.PUBLIC_URL || 'http://localhost:3070').replace(/\/+$/, ''),

	/** SQLite database file. */
	dbPath: path.resolve(ROOT, process.env.DB_PATH || './data/fanfic.db'),

	/** Built website (vite build output). */
	distDir: path.resolve(ROOT, 'dist'),

	/** Days a room may sit untouched before it's deleted. */
	roomIdleDays: intEnv('ROOM_IDLE_DAYS', 14),

	/** Days a finished story keeps its share link. */
	storyKeepDays: intEnv('STORY_KEEP_DAYS', 90),

	/** Most players allowed in one room. */
	maxPlayers: intEnv('MAX_PLAYERS', 16),

	/** Rooms one IP may create per 10 minutes. */
	roomCreateLimit: intEnv('ROOM_CREATE_LIMIT', 5),
};
