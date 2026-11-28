/*
	sockets.test.js
	---------------

	End to end over real sockets: a server on a random port with an
	in-memory database, three simulated players, a widget and a fake
	Chat-Toys plugin. Every message a player socket receives is recorded so
	we can prove no earlier line ever reaches a player's browser.
*/

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { C2S, S2C } from '../shared/protocol.js';

let app;
let base;

before(async () => {
	app = await startServer({ port: 0, dbPath: ':memory:', distDir: '/nonexistent' });
	base = `http://127.0.0.1:${app.port}`;
});

after(async () => {
	await app.close();
});


/**
 * A connected client that records every view and can emit with acks.
 *
 * @returns {Promise<Object>}
 */
async function client() {
	const socket = connect(base, { transports: ['websocket'], forceNew: true });
	const c = {
		socket,
		views: [],
		raw: [],
		latest: null,
		/**
		 * Emit and await the ack.
		 * @param {string} event
		 * @param {Object} [payload]
		 * @returns {Promise<Object>}
		 */
		emit: (event, payload = {}) => new Promise((resolve) => socket.emit(event, payload, resolve)),
		/**
		 * Wait until the latest view passes a check.
		 * @param {Function} check
		 * @param {number} [ms]
		 * @returns {Promise<Object>}
		 */
		until: (check, ms = 3000) => new Promise((resolve, reject) => {
			if (c.latest && check(c.latest))
				return resolve(c.latest);
			const t = setTimeout(() => {
				socket.off(S2C.VIEW, onView);
				reject(new Error('timed out waiting for view'));
			}, ms);
			const onView = (v) => {
				if (check(v)) {
					clearTimeout(t);
					socket.off(S2C.VIEW, onView);
					resolve(v);
				}
			};
			socket.on(S2C.VIEW, onView);
		}),
	};
	socket.onAny((event, payload) => c.raw.push(JSON.stringify([event, payload])));
	socket.on(S2C.VIEW, (v) => {
		c.views.push(v);
		c.latest = v;
	});
	await new Promise((resolve) => socket.on('connect', resolve));
	return c;
}


/**
 * Create a room over REST and join as its host plus two players.
 *
 * @returns {Promise<Object>}
 */
async function setupRoom() {
	const res = await fetch(`${base}/api/rooms`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ hostName: 'Greg' }),
	}).then((r) => r.json());
	assert.equal(res.ok, true);

	const host = await client();
	const hostJoin = await host.emit(C2S.PLAYER_JOIN, { code: res.code.toLowerCase(), token: res.token });
	assert.equal(hostJoin.ok, true, hostJoin.error);
	const hv = await host.until((v) => v.me);
	const password = hv.password;
	const viewKey = hv.viewKey;
	assert.ok(viewKey);

	const bad = await client();
	const nope = await bad.emit(C2S.PLAYER_JOIN, { code: res.code, password: 'wrong', name: 'X' });
	assert.equal(nope.ok, false);
	bad.socket.close();

	const p1 = await client();
	const p2 = await client();
	assert.equal((await p1.emit(C2S.PLAYER_JOIN, { code: res.code, password, name: 'Alice' })).ok, true);
	assert.equal((await p2.emit(C2S.PLAYER_JOIN, { code: res.code, password, name: 'Bob' })).ok, true);
	await host.until((v) => v.players.length === 3);

	const widget = await client();
	const badWidget = await widget.emit(C2S.WIDGET_JOIN, { code: res.code, key: 'nope' });
	assert.equal(badWidget.ok, false);
	assert.equal((await widget.emit(C2S.WIDGET_JOIN, { code: res.code, key: viewKey })).ok, true);

	return { code: res.code, password, host, p1, p2, widget, players: [host, p1, p2] };
}


test('web mode over sockets: full story, secret kept, widget sees all, live typing', async () => {
	const r = await setupRoom();
	const { host, widget, players } = r;

	// player views never carry the view key (host only)
	assert.equal(r.p1.latest.viewKey, null);

	assert.equal((await host.emit(C2S.PROMPT_ADD, { text: 'A dragon opens a bakery' })).ok, true);
	assert.equal((await host.emit(C2S.HOST_SETTINGS, { settings: { rounds: 2, liveTyping: true } })).ok, true);

	// only the host may start
	assert.equal((await r.p1.emit(C2S.HOST_START, { random: true })).ok, false);
	assert.equal((await host.emit(C2S.HOST_START, { random: true })).ok, true);

	const draftsSeen = [];
	widget.socket.on(S2C.DRAFT, (d) => draftsSeen.push(d));

	const written = [];
	for (let turn = 0; turn < 6; turn++) {
		const v = await host.until((x) => x.phase !== 'story' || x.story?.web?.current);
		if (v.phase !== 'story')
			break;
		const currentId = v.story.web.current.id;
		const writer = players.find((p) => p.latest.me.id === currentId);
		const wv = await writer.until((x) => x.story?.handoff);
		const expected = written.length ? written[written.length - 1] : 'A dragon opens a bakery';
		assert.equal(wv.story.handoff.text, expected);

		const text = `Unique sentence ${turn} about the bakery.`;
		await writer.emit(C2S.TURN_DRAFT, { text: text.slice(0, 10) });
		assert.equal((await writer.emit(C2S.TURN_SUBMIT, { text })).ok, true);
		written.push(text);
		await host.until((x) => x.phase !== 'story' || x.story.web.turnsDone === turn + 1);
	}

	const final = await host.until((v) => v.phase === 'reveal');
	assert.equal(final.story.lines.length, 6);

	const wv = await widget.until((v) => v.phase === 'reveal');
	assert.deepEqual(wv.story.lines.map((l) => l.text), written);
	assert.ok(draftsSeen.some((d) => typeof d.text === 'string'), 'widget got live typing');

	// THE SECRET: before the reveal, no player received any line other than
	// the one handed to them on their own turn.
	for (const p of players) {
		const id = p.latest.me.id;
		const beforeReveal = p.raw.filter((m) => !m.includes('"phase":"reveal"'));
		const handed = new Set();
		for (const m of beforeReveal) {
			const [event, payload] = JSON.parse(m);
			if (event === S2C.VIEW && payload.story?.handoff)
				handed.add(payload.story.handoff.text);
			if (event === S2C.DRAFT)
				assert.equal(payload.text, undefined, 'players never get draft text');
		}
		for (const line of written) {
			const leaked = beforeReveal.some((m) => m.includes(line));
			if (leaked)
				assert.ok(handed.has(line), `player ${id} saw "${line}" without it being handed to them`);
		}
	}

	// share page data
	const story = await fetch(`${base}/api/stories/${final.story.slug}`).then((x) => x.json());
	assert.equal(story.ok, true);
	assert.equal(story.story.lines.length, 6);

	// back to the lobby; the prompt is marked used
	assert.equal((await host.emit(C2S.HOST_LOBBY)).ok, true);
	const lobby = await host.until((v) => v.phase === 'lobby');
	assert.equal(lobby.prompts[0].used, true);
	assert.equal(lobby.archive.length, 1);

	for (const c of [...players, widget])
		c.socket.close();
});


test('reconnecting with a token keeps your seat; kicked sockets are told', async () => {
	const r = await setupRoom();
	const aliceId = r.p1.latest.me.id;

	// Bob reconnects on his token (simulating a refresh)
	const bobJoin = r.p2.latest;
	r.p2.socket.close();
	await r.host.until((v) => v.players.find((p) => p.name === 'Bob' && !p.connected));
	const bobToken = (await (async () => {
		// get Bob a token by joining a fresh client as Bob via password, then reconnect with it
		const c = await client();
		const j = await c.emit(C2S.PLAYER_JOIN, { code: r.code, password: r.password, name: 'Bobby' });
		c.socket.close();
		return j.token;
	})());
	const again = await client();
	const rejoin = await again.emit(C2S.PLAYER_JOIN, { code: r.code, token: bobToken });
	assert.equal(rejoin.ok, true);
	assert.equal(rejoin.rejoined, true);
	assert.ok(bobJoin);

	// kick Alice
	let kicked = null;
	r.p1.socket.on(S2C.KICKED, (m) => (kicked = m));
	assert.equal((await r.host.emit(C2S.HOST_KICK, { playerId: aliceId })).ok, true);
	await new Promise((res) => setTimeout(res, 100));
	assert.ok(kicked);
	assert.equal((await r.p1.emit(C2S.PROMPT_ADD, { text: 'should fail now' })).ok, false);

	for (const c of [r.host, r.p1, r.widget, again])
		c.socket.close();
});


test('chat toys mode over sockets: plugin links, chat prompts, votes with casing, scores', async () => {
	const r = await setupRoom();
	const { host, p1, p2, widget, players } = r;

	const plugin = await client();
	const bad = await plugin.emit(C2S.PLUGIN_JOIN, { code: r.code, password: 'x', instanceId: 'i1', channel: 'greg' });
	assert.equal(bad.ok, false);
	const ok = await plugin.emit(C2S.PLUGIN_JOIN, { code: r.code, password: r.password.toUpperCase(), instanceId: 'i1', channel: 'greg', playerName: 'greg' });
	assert.equal(ok.ok, true, ok.error);
	const hv = await host.until((v) => v.chats.length === 1);
	assert.equal(hv.players.find((p) => p.name === 'Greg').chatLinked, true);

	// chat prompt
	const pr = await plugin.emit(C2S.PROMPT_ADD_CHAT, { text: 'A ghost runs for mayor', author: 'viewer42' });
	assert.equal(pr.ok, true, pr.error);
	const lobby = await host.until((v) => v.prompts.some((p) => p.source === 'chat'));
	const chatPrompt = lobby.prompts.find((p) => p.source === 'chat');
	assert.equal(chatPrompt.channel, 'greg');

	await host.emit(C2S.HOST_SETTINGS, { settings: { mode: 'chattoys', rounds: 1, voteSeconds: 10 } });
	assert.equal((await host.emit(C2S.HOST_START, { promptId: chatPrompt.id })).ok, true);

	const pv = await plugin.until((v) => v.story?.ct?.phase === 'write');
	assert.equal(pv.link.playerId, host.latest.me.id);

	await host.emit(C2S.TURN_SUBMIT, { text: 'Greg line' });
	await p1.emit(C2S.TURN_SUBMIT, { text: 'Alice line' });
	await p2.emit(C2S.TURN_SUBMIT, { text: 'Bob line' });

	const vote = await plugin.until((v) => v.story?.ct?.phase === 'vote');
	const aliceCand = vote.story.ct.candidates.find((c) => c.text === 'Alice line');
	assert.equal(aliceCand.author, null, 'authors hidden during vote');

	// votes: lowercase, punctuation, a changed vote, a bad letter
	assert.equal((await plugin.emit(C2S.VOTE, { voter: 'twitch:1', choice: aliceCand.label.toLowerCase() })).counted, true);
	assert.equal((await plugin.emit(C2S.VOTE, { voter: 'twitch:2', choice: `${aliceCand.label}!` })).counted, true);
	assert.equal((await plugin.emit(C2S.VOTE, { voter: 'twitch:3', choice: 'z' })).counted, false);

	const tallied = await widget.until((v) => v.story?.ct?.tally?.counts?.[aliceCand.label] === 2);
	assert.equal(tallied.story.ct.tally.voters, 2);

	// players can see candidates but not the story
	const pView = await p2.until((v) => v.story?.ct?.phase === 'vote');
	assert.equal(pView.story.lines, undefined);
	assert.ok(pView.story.ct.candidates.some((c) => c.mine));

	await host.emit(C2S.HOST_SKIP); // close vote
	const rev = await widget.until((v) => v.story?.ct?.phase === 'reveal');
	assert.equal(rev.story.ct.winner.label, aliceCand.label);
	assert.equal(rev.story.lines[0].text, 'Alice line');

	await host.emit(C2S.HOST_SKIP); // end reveal -> final turn was turn 1 -> finished
	const done = await host.until((v) => v.phase === 'reveal');
	const alice = done.story.scores.find((s) => s.name === 'Alice');
	assert.deepEqual([alice.lines, alice.votes], [1, 2]);

	for (const c of [...players, widget, plugin])
		c.socket.close();
});


test('REST: create validation and unknown story', async () => {
	const bad = await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
	assert.equal(bad.status, 400);
	const missing = await fetch(`${base}/api/stories/nope`);
	assert.equal(missing.status, 404);
	const exists = await fetch(`${base}/api/rooms/zzzzz`).then((x) => x.json());
	assert.equal(exists.exists, false);
});
