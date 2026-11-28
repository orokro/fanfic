/*
	restart.test.js
	---------------

	A deploy (pm2 reload) mid-story: stop the server, start a new one on the
	same database, and check players rejoin on their tokens and the story
	carries on from the same turn with the same lines.
*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as connect } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { C2S, S2C } from '../shared/protocol.js';

/**
 * Connect, join as a player and wait for the first view.
 *
 * @param {string} base
 * @param {Object} join - player:join payload
 * @returns {Promise<{ socket: Object, ack: Object, view: Object }>}
 */
async function player(base, join) {
	const socket = connect(base, { transports: ['websocket'], forceNew: true });
	socket.on(S2C.VIEW, (v) => (socket.latest = v));
	await new Promise((r) => socket.on('connect', r));
	const viewP = new Promise((r) => socket.once(S2C.VIEW, r));
	const ack = await new Promise((r) => socket.emit(C2S.PLAYER_JOIN, join, r));
	assert.equal(ack.ok, true, ack.error);
	return { socket, ack, view: await viewP };
}


/**
 * Wait for a view passing a check.
 *
 * @param {Object} socket
 * @param {Function} check
 * @returns {Promise<Object>}
 */
function nextView(socket, check) {
	return new Promise((resolve) => {
		if (socket.latest && check(socket.latest)) {
			resolve(socket.latest);
			return;
		}
		const on = (v) => {
			if (check(v)) {
				socket.off(S2C.VIEW, on);
				resolve(v);
			}
		};
		socket.on(S2C.VIEW, on);
	});
}


test('a restart mid-story keeps seats, lines and the current turn', async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fanfic-'));
	const dbPath = path.join(dir, 'test.db');

	// ---- first server ----
	let app = await startServer({ port: 0, dbPath, distDir: '/nonexistent' });
	let base = `http://127.0.0.1:${app.port}`;

	const created = await fetch(`${base}/api/rooms`, {
		method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hostName: 'Host' }),
	}).then((r) => r.json());

	const host = await player(base, { code: created.code, token: created.token });
	const guest = await player(base, { code: created.code, password: host.view.password, name: 'Guest' });

	await new Promise((r) => host.socket.emit(C2S.PROMPT_ADD, { text: 'Restart-proof prompt' }, r));
	await new Promise((r) => host.socket.emit(C2S.HOST_SETTINGS, { settings: { endMode: 'manual' } }, r));
	await new Promise((r) => host.socket.emit(C2S.HOST_START, { random: true }, r));

	// write two lines
	for (let i = 0; i < 2; i++) {
		const v = await nextView(host.socket, (x) => x.story?.web?.turnsDone === i);
		const writer = v.story.web.current.id === host.ack.playerId ? host : guest;
		const ack = await new Promise((r) => writer.socket.emit(C2S.TURN_SUBMIT, { text: `line ${i}` }, r));
		assert.equal(ack.ok, true, ack.error);
	}
	const before = await nextView(host.socket, (x) => x.story?.web?.turnsDone === 2);
	const currentBefore = before.story.web.current.id;

	host.socket.close();
	guest.socket.close();
	await app.close();

	// ---- second server, same database ----
	app = await startServer({ port: 0, dbPath, distDir: '/nonexistent' });
	base = `http://127.0.0.1:${app.port}`;

	const host2 = await player(base, { code: created.code, token: host.ack.token });
	const guest2 = await player(base, { code: created.code, token: guest.ack.token });
	assert.equal(host2.ack.playerId, host.ack.playerId);
	assert.equal(guest2.ack.rejoined, true);

	const after = host2.view.story ? host2.view : await nextView(host2.socket, (x) => x.story);
	assert.equal(after.phase, 'story');
	assert.equal(after.story.web.turnsDone, 2);
	assert.equal(after.story.web.current.id, currentBefore);

	// the story goes on and ends with all three lines
	const writer = currentBefore === host.ack.playerId ? host2 : guest2;
	await new Promise((r) => host2.socket.emit(C2S.HOST_FINAL_NEXT, {}, r));
	await new Promise((r) => writer.socket.emit(C2S.TURN_SUBMIT, { text: 'line 2' }, r));
	const v3 = await nextView(host2.socket, (x) => x.story?.web?.turnsDone === 3);
	const last = v3.story.web.current.id === host.ack.playerId ? host2 : guest2;
	await new Promise((r) => last.socket.emit(C2S.TURN_SUBMIT, { text: 'the end' }, r));
	const done = await nextView(host2.socket, (x) => x.phase === 'reveal');
	assert.deepEqual(done.story.lines.map((l) => l.text), ['line 0', 'line 1', 'line 2', 'the end']);

	host2.socket.close();
	guest2.socket.close();
	await app.close();
	fs.rmSync(dir, { recursive: true, force: true });
});
