/*
	roomStore.js
	------------

	The player's connection to one room: a socket, the latest view the
	server sent, and wrappers for every action. One store per page; the Room
	page creates it and hands it to child components via provide/inject.

	Reconnects are automatic: when the socket comes back we re-join with the
	saved token, so a Wi-Fi blip or a server restart puts you back where you
	were.
*/

import { reactive, readonly } from 'vue';
import { io } from 'socket.io-client';
import { C2S, S2C } from '@shared/protocol.js';
import { syncClock } from './clock.js';
import { getToken, setToken, clearToken, setName } from './storage.js';

/** Provide/inject key for the store. */
export const ROOM_KEY = Symbol('room');


/**
 * Create a store for a room page.
 *
 * @param {string} code - room code (uppercase)
 * @returns {Object} store
 */
export function createRoomStore(code) {

	const state = reactive({
		/** 'idle' | 'connecting' | 'joined' | 'needsJoin' | 'error' | 'kicked' | 'gone' */
		status: 'idle',
		error: '',
		connected: false,
		view: null,
		typing: {},           // playerId -> true while they're typing
		toasts: [],
	});

	let socket = null;
	let joinArgs = null;
	let toastId = 0;
	const typingTimers = {};


	/**
	 * Show a short message in the corner.
	 *
	 * @param {string} text
	 * @param {string} [kind='info'] - 'info' | 'error' | 'good'
	 */
	function toast(text, kind = 'info') {
		const id = ++toastId;
		state.toasts.push({ id, text, kind });
		setTimeout(() => {
			const i = state.toasts.findIndex((t) => t.id === id);
			if (i !== -1)
				state.toasts.splice(i, 1);
		}, kind === 'error' ? 5000 : 3200);
	}


	/**
	 * Emit with an ack, resolving to the ack ({ ok, error, ... }).
	 *
	 * @param {string} event
	 * @param {Object} [payload]
	 * @returns {Promise<Object>}
	 */
	function emit(event, payload = {}) {
		return new Promise((resolve) => {
			if (!socket || !socket.connected) {
				resolve({ ok: false, error: 'Reconnecting… try again in a second.' });
				return;
			}
			const timer = setTimeout(() => resolve({ ok: false, error: 'The server didn\'t answer. Try again?' }), 8000);
			socket.emit(event, payload, (res) => {
				clearTimeout(timer);
				resolve(res || { ok: false, error: 'No reply.' });
			});
		});
	}


	/**
	 * Emit an action and toast any error.
	 *
	 * @param {string} event
	 * @param {Object} [payload]
	 * @returns {Promise<Object>}
	 */
	async function act(event, payload) {
		const res = await emit(event, payload);
		if (!res.ok && res.error)
			toast(res.error, 'error');
		return res;
	}


	/**
	 * Send the join for the current joinArgs.
	 *
	 * @returns {Promise<Object>} ack
	 */
	async function sendJoin() {
		const res = await emit(C2S.PLAYER_JOIN, { code, ...joinArgs });
		if (res.ok) {
			setToken(code, res.token);
			joinArgs = { token: res.token };
			state.status = 'joined';
			state.error = '';
		}
		return res;
	}


	/**
	 * Open the socket (once) and wire events.
	 */
	function ensureSocket() {
		if (socket)
			return;
		socket = io({ transports: ['websocket', 'polling'], reconnectionDelayMax: 4000 });

		// (re)connected: re-join automatically, but only with a saved token.
		// Password joins are sent by joinWithPassword itself; doing it here
		// as well would race it and create two seats for one person.
		socket.on('connect', async () => {
			state.connected = true;
			if (!joinArgs?.token)
				return;
			const res = await sendJoin();
			if (!res.ok)
				onJoinFailed(res.error);
		});

		socket.on('disconnect', () => {
			state.connected = false;
		});

		socket.on(S2C.VIEW, (view) => {
			syncClock(view.serverNow);
			state.view = view;
		});

		socket.on(S2C.DRAFT, ({ playerId, typing }) => {
			state.typing[playerId] = !!typing;
			clearTimeout(typingTimers[playerId]);
			typingTimers[playerId] = setTimeout(() => (state.typing[playerId] = false), 3000);
		});

		socket.on(S2C.KICKED, ({ message }) => {
			clearToken(code);
			joinArgs = null;
			state.status = 'kicked';
			state.error = message;
			state.view = null;
		});
	}


	/**
	 * A join (or auto re-join) was refused.
	 *
	 * @param {string} error
	 */
	function onJoinFailed(error) {
		const msg = error || 'Couldn\'t join.';
		if (/removed/i.test(msg)) {
			clearToken(code);
			state.status = 'kicked';
		}
		else if (/No room/i.test(msg))
			state.status = 'gone';
		else if (joinArgs?.token) {
			// stale token (room was reset?) - ask for the password again
			clearToken(code);
			state.status = 'needsJoin';
		}
		else
			state.status = 'needsJoin';
		joinArgs = null;
		state.error = msg;
	}


	/**
	 * Join with a saved token if we have one; otherwise wait for the form.
	 */
	async function start() {
		ensureSocket();
		const token = getToken(code);
		if (!token) {
			state.status = 'needsJoin';
			return;
		}
		joinArgs = { token };
		state.status = 'connecting';
		if (socket.connected) {
			const res = await sendJoin();
			if (!res.ok)
				onJoinFailed(res.error);
		}
	}


	/**
	 * Join from the form.
	 *
	 * @param {Object} args - { name, password }
	 * @returns {Promise<Object>} ack
	 */
	async function joinWithPassword({ name, password }) {
		ensureSocket();
		setName(name);
		joinArgs = { name, password };
		state.status = 'connecting';
		if (!socket.connected)
			await new Promise((resolve) => socket.once('connect', resolve));
		const res = await sendJoin();
		if (!res.ok)
			onJoinFailed(res.error);
		return res;
	}


	/**
	 * Leave the room for good on this device.
	 *
	 * @returns {Promise<void>}
	 */
	async function leave() {
		await emit(C2S.LEAVE);
		clearToken(code);
		joinArgs = null;
		state.status = 'needsJoin';
		state.view = null;
	}


	/** Close the socket (page unmount). */
	function dispose() {
		socket?.close();
		socket = null;
	}


	/** Throttled live typing (about 6 per second). */
	let draftTimer = null;
	let pendingDraft = null;
	function sendDraft(text) {
		pendingDraft = text;
		if (draftTimer)
			return;
		socket?.emit(C2S.TURN_DRAFT, { text: pendingDraft });
		draftTimer = setTimeout(() => {
			draftTimer = null;
			if (pendingDraft !== null)
				socket?.emit(C2S.TURN_DRAFT, { text: pendingDraft });
			pendingDraft = null;
		}, 160);
	}


	return {
		code,
		state: readonly(state),
		start,
		joinWithPassword,
		leave,
		dispose,
		toast,
		sendDraft,

		addPrompt: (text) => act(C2S.PROMPT_ADD, { text }),
		removePrompt: (id) => act(C2S.PROMPT_REMOVE, { id }),
		setProfile: (changes) => act(C2S.PROFILE, changes),
		updateSettings: (settings) => act(C2S.HOST_SETTINGS, { settings }),
		reorder: (order) => act(C2S.HOST_REORDER, { order }),
		kick: (playerId) => act(C2S.HOST_KICK, { playerId }),
		makeHost: (playerId) => act(C2S.HOST_TRANSFER, { playerId }),
		startStory: (pick) => act(C2S.HOST_START, pick),
		skip: () => act(C2S.HOST_SKIP),
		finalNext: () => act(C2S.HOST_FINAL_NEXT),
		extend: () => act(C2S.HOST_EXTEND),
		pause: (paused) => act(C2S.HOST_PAUSE, { paused }),
		endStory: () => act(C2S.HOST_END),
		backToLobby: () => act(C2S.HOST_LOBBY),
		submit: (text) => act(C2S.TURN_SUBMIT, { text }),
	};
}
