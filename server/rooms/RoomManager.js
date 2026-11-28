/*
	RoomManager.js
	--------------

	Owns every loaded Room: creates them with unique codes, loads them from
	SQLite on first use, writes snapshots through (debounced) on every change,
	and sweeps out idle rooms and expired stories.

	Rooms with no open sockets are unloaded from memory after a while; they
	stay in the database and load again the next time someone connects.
*/

import { Room } from './Room.js';
import * as ids from '../util/ids.js';

/** Debounce for snapshot writes, ms. */
const SAVE_DELAY = 300;

/** Unload a room from memory after this long with no sockets, ms. */
const UNLOAD_AFTER = 60 * 60 * 1000;


export class RoomManager {

	/**
	 * @param {import('../db.js').Store} store
	 * @param {Object} opts
	 * @param {Object} opts.config - app config (idle days, limits)
	 * @param {Function} [opts.onChange] - (room, soft) after every change
	 * @param {Function} [opts.onDraft] - (room, draft) live typing
	 * @param {Function} [opts.onKick] - (room, playerId)
	 * @param {Function} [opts.rng] - for tests
	 */
	constructor(store, { config, onChange, onDraft, onKick, rng } = {}) {
		this.store = store;
		this.config = config;
		this.rooms = new Map();
		this._saveTimers = new Map();
		this._emptySince = new Map();
		this.rng = rng;

		this.hooks = {
			onChange: (room, soft) => {
				if (!soft)
					this._scheduleSave(room);
				onChange?.(room, soft);
			},
			onDraft: (room, draft) => onDraft?.(room, draft),
			onKick: (room, playerId) => onKick?.(room, playerId),
			onArchive: (record) => this.store.saveStory(record),
		};
	}


	/**
	 * Options passed to every Room.
	 *
	 * @returns {Object}
	 */
	_roomOpts() {
		return { maxPlayers: this.config.maxPlayers, rng: this.rng };
	}


	/**
	 * Normalize what a user typed as a room code.
	 *
	 * @param {*} code
	 * @returns {string}
	 */
	static normalizeCode(code) {
		return String(code ?? '').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
	}


	/**
	 * Create a room and its host.
	 *
	 * @param {string} hostName
	 * @returns {{ room: Room, player: Object, token: string }}
	 */
	create(hostName) {
		let code;
		do
			code = ids.roomCode();
		while (this.rooms.has(code) || this.store.roomExists(code));

		const made = Room.create({ code, hostName }, this.hooks, this._roomOpts());
		this.rooms.set(code, made.room);
		this.store.saveRoom(made.room.toJSON());
		return made;
	}


	/**
	 * Get a room, loading it from the database if needed.
	 *
	 * @param {string} rawCode
	 * @returns {Room|null}
	 */
	get(rawCode) {
		const code = RoomManager.normalizeCode(rawCode);
		if (code.length !== 5)
			return null;
		if (this.rooms.has(code))
			return this.rooms.get(code);

		const snapshot = this.store.loadRoom(code);
		if (!snapshot)
			return null;
		const room = Room.fromJSON(snapshot, this.hooks, this._roomOpts());
		this.rooms.set(code, room);
		return room;
	}


	/**
	 * @param {string} rawCode
	 * @returns {boolean}
	 */
	exists(rawCode) {
		const code = RoomManager.normalizeCode(rawCode);
		return this.rooms.has(code) || this.store.roomExists(code);
	}


	/**
	 * Write a room snapshot soon (coalesces bursts of changes).
	 *
	 * @param {Room} room
	 */
	_scheduleSave(room) {
		if (this._saveTimers.has(room.code))
			return;
		const t = setTimeout(() => {
			this._saveTimers.delete(room.code);
			this.save(room);
		}, SAVE_DELAY);
		t.unref?.();
		this._saveTimers.set(room.code, t);
	}


	/**
	 * Write a room snapshot now.
	 *
	 * @param {Room} room
	 */
	save(room) {
		try {
			this.store.saveRoom(room.toJSON());
		}
		catch (e) {
			console.error(`[rooms] failed to save ${room.code}:`, e);
		}
	}


	/**
	 * Write every pending snapshot immediately (shutdown).
	 */
	flushAll() {
		for (const [code, t] of this._saveTimers) {
			clearTimeout(t);
			const room = this.rooms.get(code);
			if (room)
				this.save(room);
		}
		this._saveTimers.clear();
	}


	/**
	 * Hourly housekeeping: unload quiet rooms from memory, delete rooms idle
	 * past the limit, and drop expired stories.
	 *
	 * @param {Function} hasSockets - (code) => boolean, any sockets in that room
	 * @returns {{ unloaded: number, deleted: number, stories: number }}
	 */
	sweep(hasSockets) {
		const now = Date.now();
		let unloaded = 0;
		let deleted = 0;

		// unload rooms nobody has had open for a while
		for (const [code, room] of this.rooms) {
			if (hasSockets(code)) {
				this._emptySince.delete(code);
				continue;
			}
			const since = this._emptySince.get(code) ?? now;
			this._emptySince.set(code, since);
			if (now - since >= UNLOAD_AFTER) {
				this.save(room);
				room.dispose();
				this.rooms.delete(code);
				this._emptySince.delete(code);
				unloaded++;
			}
		}

		// delete long-idle rooms
		const idleBefore = now - this.config.roomIdleDays * 24 * 60 * 60 * 1000;
		for (const code of this.store.idleRoomCodes(idleBefore)) {
			if (hasSockets(code))
				continue;
			this.rooms.get(code)?.dispose();
			this.rooms.delete(code);
			this.store.deleteRoom(code);
			deleted++;
		}

		const stories = this.store.deleteStoriesBefore(now - this.config.storyKeepDays * 24 * 60 * 60 * 1000);
		return { unloaded, deleted, stories };
	}
}
