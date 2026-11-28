/*
	db.js
	-----

	SQLite via Node's built-in node:sqlite (Node 22.13+), so there's no
	native module to compile on install. Two tables:

	  rooms    - one row per room; the whole live room (players, prompts,
	             settings, the story in progress) as a JSON snapshot, written
	             through on every change so a restart picks up mid-game.
	  stories  - finished stories, kept for the /s/:slug share page and the
	             room's archive list.

	Schema changes go in MIGRATIONS; PRAGMA user_version tracks which ran.
*/

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Ordered schema migrations. Append only; never edit a shipped entry.
 * @type {Array<string>}
 */
const MIGRATIONS = [
	`
	CREATE TABLE rooms (
		code            TEXT PRIMARY KEY,
		state_json      TEXT NOT NULL,
		created_at      INTEGER NOT NULL,
		last_active_at  INTEGER NOT NULL
	);
	CREATE TABLE stories (
		slug            TEXT PRIMARY KEY,
		room_code       TEXT NOT NULL,
		data_json       TEXT NOT NULL,
		ended_at        INTEGER NOT NULL
	);
	CREATE INDEX stories_room ON stories(room_code, ended_at);
	`,
];


/**
 * Thin wrapper around the database with the handful of queries the app needs.
 */
export class Store {

	/**
	 * Open (and migrate) the database.
	 *
	 * @param {string} file - path to the .db file, or ':memory:'
	 */
	constructor(file) {
		if (file !== ':memory:')
			fs.mkdirSync(path.dirname(file), { recursive: true });

		this.db = new DatabaseSync(file);
		if (file !== ':memory:')
			this.db.exec('PRAGMA journal_mode = WAL');
		this.db.exec('PRAGMA foreign_keys = ON');
		this.db.exec('PRAGMA busy_timeout = 3000');
		this._migrate();

		this._q = {
			getRoom: this.db.prepare('SELECT state_json FROM rooms WHERE code = ?'),
			roomExists: this.db.prepare('SELECT 1 FROM rooms WHERE code = ?'),
			upsertRoom: this.db.prepare(`
				INSERT INTO rooms (code, state_json, created_at, last_active_at)
				VALUES (@code, @state, @created, @active)
				ON CONFLICT(code) DO UPDATE SET state_json = @state, last_active_at = @active
			`),
			deleteRoom: this.db.prepare('DELETE FROM rooms WHERE code = ?'),
			idleRooms: this.db.prepare('SELECT code FROM rooms WHERE last_active_at < ?'),
			putStory: this.db.prepare(`
				INSERT OR REPLACE INTO stories (slug, room_code, data_json, ended_at)
				VALUES (@slug, @room, @data, @ended)
			`),
			getStory: this.db.prepare('SELECT data_json FROM stories WHERE slug = ?'),
			deleteOldStories: this.db.prepare('DELETE FROM stories WHERE ended_at < ?'),
		};
	}


	/**
	 * Run any migrations newer than the database's user_version.
	 */
	_migrate() {
		const current = Number(this.db.prepare('PRAGMA user_version').get().user_version) || 0;
		for (let i = current; i < MIGRATIONS.length; i++) {
			this.db.exec('BEGIN');
			try {
				this.db.exec(MIGRATIONS[i]);
				this.db.exec(`PRAGMA user_version = ${i + 1}`);
				this.db.exec('COMMIT');
			}
			catch (e) {
				this.db.exec('ROLLBACK');
				throw e;
			}
		}
	}


	/**
	 * @param {string} code - room code
	 * @returns {Object|null} parsed room snapshot
	 */
	loadRoom(code) {
		const row = this._q.getRoom.get(code);
		return row ? JSON.parse(row.state_json) : null;
	}


	/**
	 * @param {string} code - room code
	 * @returns {boolean} whether a room with this code is stored
	 */
	roomExists(code) {
		return !!this._q.roomExists.get(code);
	}


	/**
	 * Insert or update a room snapshot.
	 *
	 * @param {Object} snapshot - Room#toJSON() output
	 */
	saveRoom(snapshot) {
		this._q.upsertRoom.run({
			code: snapshot.code,
			state: JSON.stringify(snapshot),
			created: snapshot.createdAt,
			active: snapshot.lastActiveAt,
		});
	}


	/**
	 * @param {string} code - room code
	 */
	deleteRoom(code) {
		this._q.deleteRoom.run(code);
	}


	/**
	 * Codes of rooms untouched since a given time.
	 *
	 * @param {number} before - epoch ms
	 * @returns {Array<string>}
	 */
	idleRoomCodes(before) {
		return this._q.idleRooms.all(before).map((r) => r.code);
	}


	/**
	 * Store a finished story.
	 *
	 * @param {Object} story - archived story record (see Room#_archiveRecord)
	 */
	saveStory(story) {
		this._q.putStory.run({
			slug: story.slug,
			room: story.roomCode,
			data: JSON.stringify(story),
			ended: story.endedAt,
		});
	}


	/**
	 * @param {string} slug - story share slug
	 * @returns {Object|null}
	 */
	loadStory(slug) {
		const row = this._q.getStory.get(slug);
		return row ? JSON.parse(row.data_json) : null;
	}


	/**
	 * Delete stories that ended before a given time.
	 *
	 * @param {number} before - epoch ms
	 * @returns {number} rows deleted
	 */
	deleteStoriesBefore(before) {
		return Number(this._q.deleteOldStories.run(before).changes);
	}


	/**
	 * Online backup to another file (used by scripts/backup.js). VACUUM INTO
	 * writes a clean, consistent copy and is safe while the server runs.
	 *
	 * @param {string} dest - destination path (must not exist yet)
	 */
	backup(dest) {
		this.db.prepare('VACUUM INTO ?').run(dest);
	}


	/** Close the database. */
	close() {
		this.db.close();
	}
}
