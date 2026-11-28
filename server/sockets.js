/*
	sockets.js
	----------

	Socket.IO wiring. Each socket joins one room in one role (player, widget
	or plugin; see shared/protocol.js) and gets its own filtered view from
	rooms/views.js whenever the room changes.

	Broadcasts are coalesced: any number of changes in one tick send one view
	per socket; vote-only ("soft") changes are throttled to 4 per second.

	Every client -> server event takes (payload, ack) and acks with
	{ ok: true, ... } or { ok: false, error } where error is a message the
	client can show as-is.
*/

import { ROLE, C2S, S2C } from '../shared/protocol.js';
import { RoomError } from './rooms/Room.js';
import { RoomManager } from './rooms/RoomManager.js';
import { playerView, widgetView, pluginView } from './rooms/views.js';
import { safeEqual } from './util/ids.js';

/** Soft (vote) broadcast throttle, ms. */
const SOFT_INTERVAL = 250;

/** Max events per socket per second before we start dropping them. */
const EVENTS_PER_SECOND = 30;


/**
 * Socket.IO channel name for a room.
 *
 * @param {string} code
 * @returns {string}
 */
function channel(code) {
	return `room:${code}`;
}


export class SocketHub {

	/**
	 * @param {import('socket.io').Server} io
	 * @param {Function} makeManager - (hooks) => RoomManager; lets the hub
	 *   supply the change hooks the manager needs
	 */
	constructor(io, makeManager) {
		this.io = io;
		this._pendingHard = new Set();
		this._pendingSoft = new Map();
		this._flushQueued = false;

		/** @type {RoomManager} */
		this.manager = makeManager({
			onChange: (room, soft) => this.scheduleBroadcast(room, soft),
			onDraft: (room, draft) => this.sendDraft(room, draft),
			onKick: (room, playerId) => this.kickSockets(room, playerId),
		});

		io.on('connection', (socket) => this._onConnection(socket));
	}


	// =====================================================================
	// Broadcasting
	// =====================================================================

	/**
	 * Queue a view broadcast for a room.
	 *
	 * @param {import('./rooms/Room.js').Room} room
	 * @param {boolean} soft - vote tallies only (throttled)
	 */
	scheduleBroadcast(room, soft) {
		if (!soft) {
			this._pendingHard.add(room.code);
			if (!this._flushQueued) {
				this._flushQueued = true;
				setImmediate(() => this._flushHard());
			}
			return;
		}
		if (this._pendingSoft.has(room.code) || this._pendingHard.has(room.code))
			return;
		const t = setTimeout(() => {
			this._pendingSoft.delete(room.code);
			this.broadcast(room.code);
		}, SOFT_INTERVAL);
		this._pendingSoft.set(room.code, t);
	}


	/** Send every queued hard broadcast. */
	_flushHard() {
		this._flushQueued = false;
		const codes = [...this._pendingHard];
		this._pendingHard.clear();
		for (const code of codes) {
			const soft = this._pendingSoft.get(code);
			if (soft) {
				clearTimeout(soft);
				this._pendingSoft.delete(code);
			}
			this.broadcast(code);
		}
	}


	/**
	 * Sockets currently in a room.
	 *
	 * @param {string} code
	 * @returns {Array<import('socket.io').Socket>}
	 */
	socketsIn(code) {
		const idsInRoom = this.io.sockets.adapter.rooms.get(channel(code));
		if (!idsInRoom)
			return [];
		return [...idsInRoom].map((id) => this.io.sockets.sockets.get(id)).filter(Boolean);
	}


	/**
	 * Send every socket in a room its own view.
	 *
	 * @param {string} code
	 */
	broadcast(code) {
		const room = this.manager.rooms.get(code);
		if (!room)
			return;

		// widgets all get the same view; build it once
		let widget = null;
		for (const socket of this.socketsIn(code))
			socket.emit(S2C.VIEW, this._viewFor(room, socket, () => (widget = widget || widgetView(room))));
	}


	/**
	 * The view for one socket.
	 *
	 * @param {import('./rooms/Room.js').Room} room
	 * @param {import('socket.io').Socket} socket
	 * @param {Function} [widgetCached] - returns a shared widget view
	 * @returns {Object|null}
	 */
	_viewFor(room, socket, widgetCached) {
		const d = socket.data;
		if (d.role === ROLE.PLAYER)
			return playerView(room, d.playerId);
		if (d.role === ROLE.WIDGET)
			return widgetCached ? widgetCached() : widgetView(room);
		if (d.role === ROLE.PLUGIN)
			return pluginView(room, d.instanceId);
		return null;
	}


	/**
	 * Live typing: text to widgets and plugins (if the room shows it live),
	 * just a "typing" ping to players.
	 *
	 * @param {import('./rooms/Room.js').Room} room
	 * @param {Object} draft - { playerId, text }
	 */
	sendDraft(room, draft) {
		const live = room.st.settings.liveTyping;
		for (const socket of this.socketsIn(room.code)) {
			const role = socket.data.role;
			if (role === ROLE.PLAYER)
				socket.emit(S2C.DRAFT, { playerId: draft.playerId, typing: draft.text.length > 0 });
			else if (live)
				socket.emit(S2C.DRAFT, { playerId: draft.playerId, text: draft.text });
		}
	}


	/**
	 * Tell a kicked player's sockets and drop them from the room.
	 *
	 * @param {import('./rooms/Room.js').Room} room
	 * @param {string} playerId
	 */
	kickSockets(room, playerId) {
		for (const socket of this.socketsIn(room.code)) {
			if (socket.data.role === ROLE.PLAYER && socket.data.playerId === playerId) {
				socket.emit(S2C.KICKED, { message: 'The host removed you from this room.' });
				socket.leave(channel(room.code));
				socket.data = {};
			}
		}
	}


	// =====================================================================
	// Connections
	// =====================================================================

	/**
	 * Wire up one socket.
	 *
	 * @param {import('socket.io').Socket} socket
	 */
	_onConnection(socket) {
		socket.data = {};

		// crude flood guard
		let windowStart = Date.now();
		let count = 0;
		socket.use(([event], next) => {
			const now = Date.now();
			if (now - windowStart > 1000) {
				windowStart = now;
				count = 0;
			}
			if (++count > EVENTS_PER_SECOND && event !== C2S.TURN_DRAFT)
				return;
			next();
		});

		const on = (event, fn) => socket.on(event, (payload, ack) => {
			const reply = typeof ack === 'function' ? ack : () => {};
			try {
				const result = fn(payload && typeof payload === 'object' ? payload : {});
				reply({ ok: true, ...(result || {}) });
			}
			catch (e) {
				if (!(e instanceof RoomError))
					console.error(`[socket] ${event} failed:`, e);
				reply({ ok: false, error: e instanceof RoomError ? e.message : 'Something went wrong. Try again?' });
			}
		});

		// ---- joining ----
		on(C2S.PLAYER_JOIN, (p) => this._joinPlayer(socket, p));
		on(C2S.WIDGET_JOIN, (p) => this._joinWidget(socket, p));
		on(C2S.PLUGIN_JOIN, (p) => this._joinPlugin(socket, p));

		// ---- player actions ----
		const asPlayer = (fn) => (p) => {
			const { room, playerId } = this._requirePlayer(socket);
			return fn(room, playerId, p);
		};

		on(C2S.PROFILE, asPlayer((room, me, p) => room.setProfile(me, p)));
		on(C2S.LEAVE, asPlayer((room, me) => {
			room.leave(me);
			socket.leave(channel(room.code));
			socket.data = {};
		}));
		on(C2S.PROMPT_ADD, asPlayer((room, me, p) => {
			const prompt = room.addPrompt(p.text, { playerId: me });
			return { promptId: prompt.id };
		}));
		on(C2S.PROMPT_REMOVE, asPlayer((room, me, p) => room.removePrompt(me, p.id)));
		on(C2S.HOST_SETTINGS, asPlayer((room, me, p) => room.updateSettings(me, p.settings)));
		on(C2S.HOST_REORDER, asPlayer((room, me, p) => room.reorder(me, p.order)));
		on(C2S.HOST_KICK, asPlayer((room, me, p) => room.kick(me, p.playerId)));
		on(C2S.HOST_TRANSFER, asPlayer((room, me, p) => room.transferHost(me, p.playerId)));
		on(C2S.HOST_START, asPlayer((room, me, p) => room.start(me, p)));
		on(C2S.HOST_SKIP, asPlayer((room, me) => room.skip(me)));
		on(C2S.HOST_FINAL_NEXT, asPlayer((room, me) => room.finalNext(me)));
		on(C2S.HOST_EXTEND, asPlayer((room, me) => room.extend(me)));
		on(C2S.HOST_PAUSE, asPlayer((room, me, p) => room.setPaused(me, p.paused)));
		on(C2S.HOST_END, asPlayer((room, me) => room.endNow(me)));
		on(C2S.HOST_LOBBY, asPlayer((room, me) => room.backToLobby(me)));
		on(C2S.TURN_SUBMIT, asPlayer((room, me, p) => room.submit(me, p.text)));
		on(C2S.TURN_DRAFT, asPlayer((room, me, p) => room.setDraft(me, p.text)));

		// ---- plugin actions ----
		on(C2S.VOTE, (p) => {
			const room = this._requirePlugin(socket);
			return { counted: room.vote(socket.data.instanceId, p.voter, p.choice) };
		});
		on(C2S.PROMPT_ADD_CHAT, (p) => {
			const room = this._requirePlugin(socket);
			const prompt = room.addPrompt(p.text, { instanceId: socket.data.instanceId, author: p.author });
			return { promptId: prompt.id };
		});

		socket.on('disconnect', () => this._leaveCurrent(socket));
	}


	/**
	 * Load the room named in a join payload or throw.
	 *
	 * @param {Object} p - { code }
	 * @returns {import('./rooms/Room.js').Room}
	 */
	_roomFor(p) {
		const room = this.manager.get(p.code);
		if (!room)
			throw new RoomError('No room with that code. Check the letters?');
		return room;
	}


	/**
	 * Drop whatever room / role this socket currently has.
	 *
	 * @param {import('socket.io').Socket} socket
	 */
	_leaveCurrent(socket) {
		const d = socket.data;
		if (!d || !d.code)
			return;
		const room = this.manager.rooms.get(d.code);
		socket.leave(channel(d.code));
		socket.data = {};
		if (!room)
			return;
		if (d.role === ROLE.PLAYER)
			room.disconnect(d.playerId);
		else if (d.role === ROLE.PLUGIN)
			room.pluginDisconnect(d.instanceId);
		else if (d.role === ROLE.WIDGET)
			room.widgetCount(-1);
	}


	/**
	 * player:join  { code, password?, name?, token? }
	 *
	 * @param {import('socket.io').Socket} socket
	 * @param {Object} p
	 * @returns {Object} ack extras
	 */
	_joinPlayer(socket, p) {
		const room = this._roomFor(p);
		const { player, token, rejoined } = room.join({ name: p.name, password: p.password, token: p.token });
		this._leaveCurrent(socket);
		socket.data = { code: room.code, role: ROLE.PLAYER, playerId: player.id };
		socket.join(channel(room.code));
		room.connect(player.id);
		return { code: room.code, playerId: player.id, token, rejoined };
	}


	/**
	 * widget:join  { code, key }
	 *
	 * @param {import('socket.io').Socket} socket
	 * @param {Object} p
	 * @returns {Object} ack extras
	 */
	_joinWidget(socket, p) {
		const room = this._roomFor(p);
		if (!safeEqual(p.key, room.st.viewKey))
			throw new RoomError('This widget link is out of date. Copy a fresh one from the room page.');
		this._leaveCurrent(socket);
		socket.data = { code: room.code, role: ROLE.WIDGET };
		socket.join(channel(room.code));
		room.widgetCount(1);
		socket.emit(S2C.VIEW, widgetView(room));
		return { code: room.code };
	}


	/**
	 * plugin:join  { code, password, instanceId, channel, playerName? }
	 *
	 * @param {import('socket.io').Socket} socket
	 * @param {Object} p
	 * @returns {Object} ack extras
	 */
	_joinPlugin(socket, p) {
		const room = this._roomFor(p);
		if (!safeEqual(String(p.password ?? '').trim().toLowerCase(), room.st.password))
			throw new RoomError('That password doesn\'t match this room.');
		const instanceId = String(p.instanceId ?? '').slice(0, 64);
		if (!instanceId)
			throw new RoomError('Missing plugin instance id.');
		this._leaveCurrent(socket);
		socket.data = { code: room.code, role: ROLE.PLUGIN, instanceId };
		socket.join(channel(room.code));
		room.pluginConnect(instanceId, { channel: p.channel, playerName: p.playerName });
		return { code: room.code };
	}


	/**
	 * @param {import('socket.io').Socket} socket
	 * @returns {{ room: import('./rooms/Room.js').Room, playerId: string }}
	 */
	_requirePlayer(socket) {
		const d = socket.data;
		const room = d.role === ROLE.PLAYER ? this.manager.get(d.code) : null;
		if (!room)
			throw new RoomError('You\'re not in a room. Refresh the page?');
		return { room, playerId: d.playerId };
	}


	/**
	 * @param {import('socket.io').Socket} socket
	 * @returns {import('./rooms/Room.js').Room}
	 */
	_requirePlugin(socket) {
		const d = socket.data;
		const room = d.role === ROLE.PLUGIN ? this.manager.get(d.code) : null;
		if (!room)
			throw new RoomError('This plugin isn\'t linked to a room.');
		return room;
	}


	/**
	 * Does a room have any open sockets? (for the sweeper)
	 *
	 * @param {string} code
	 * @returns {boolean}
	 */
	hasSockets(code) {
		return (this.io.sockets.adapter.rooms.get(channel(code))?.size || 0) > 0;
	}
}

export { RoomManager };
