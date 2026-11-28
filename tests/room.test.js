/*
	room.test.js
	------------

	The Room state machine without sockets: joining, prompts, a full Web-mode
	story in each end mode, skips, the secret (player views), and Chat Toys
	mode turns with votes, ties, pairs and scores.
*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room, RoomError } from '../server/rooms/Room.js';
import { playerView, widgetView } from '../server/rooms/views.js';

/**
 * A room with the host plus extra players, and a manual clock.
 *
 * @param {number} extra - players besides the host
 * @param {Object} [settings] - setting overrides
 * @returns {{ room: Room, ids: Array<string>, clock: Object, archived: Array }}
 */
function makeRoom(extra = 2, settings = {}) {
	const clock = { t: 1_000_000 };
	const archived = [];
	const { room, player } = Room.create(
		{ code: 'TESTS', hostName: 'Host' },
		{ onArchive: (r) => archived.push(r) },
		{ now: () => clock.t, rng: () => 0 }
	);
	const ids = [player.id];
	for (let i = 0; i < extra; i++)
		ids.push(room.join({ name: `P${i + 1}`, password: room.st.password }).player.id);
	room.updateSettings(player.id, settings);
	room.addPrompt('A wizard loses their hat', { playerId: player.id });
	return { room, ids, clock, archived };
}


/**
 * Play the current Web-mode writer's turn.
 *
 * @param {Room} room
 * @param {string} text
 * @returns {string} who wrote
 */
function writeTurn(room, text) {
	const who = room.st.story.web.current;
	room.submit(who, text);
	return who;
}


test('join needs the right password; tokens rejoin', () => {
	const { room } = makeRoom(0);
	assert.throws(() => room.join({ name: 'X', password: 'nope' }), RoomError);
	const a = room.join({ name: 'X', password: room.st.password.toUpperCase() });
	const again = room.join({ token: a.token });
	assert.equal(again.player.id, a.player.id);
	assert.equal(again.rejoined, true);
});


test('duplicate names get a number', () => {
	const { room } = makeRoom(0);
	const a = room.join({ name: 'Host', password: room.st.password });
	assert.equal(a.player.name, 'Host 2');
});


test('kicked players can\'t come back on their token', () => {
	const { room, ids } = makeRoom(1);
	const t = room.join({ name: 'Z', password: room.st.password });
	room.kick(ids[0], t.player.id);
	assert.throws(() => room.join({ token: t.token }), /removed/);
	assert.throws(() => room.kick(ids[1], ids[0]), /host/i);
});


test('host leaving hands host to someone else', () => {
	const { room, ids } = makeRoom(2);
	room.leave(ids[0]);
	assert.equal(room.members().filter((p) => p.isHost).length, 1);
	assert.notEqual(room.members().find((p) => p.isHost).id, ids[0]);
});


test('prompts: dedupe, own delete, host delete, chat cooldown', () => {
	const { room, ids, clock } = makeRoom(1);
	const p1 = room.addPrompt('  The   toaster   gains sentience ', { playerId: ids[1] });
	assert.equal(p1.text, 'The toaster gains sentience');
	assert.equal(room.addPrompt('the toaster gains SENTIENCE', { playerId: ids[0] }).id, p1.id);
	assert.throws(() => room.addPrompt('no', { playerId: ids[1] }), /short/);

	const p2 = room.addPrompt('Host prompt here', { playerId: ids[0] });
	assert.throws(() => room.removePrompt(ids[1], p2.id), /host/i);
	room.removePrompt(ids[0], p1.id);
	assert.ok(!room.st.prompts.some((p) => p.id === p1.id));

	room.pluginConnect('inst1', { channel: 'greg', playerName: 'Host' });
	room.addPrompt('Chat prompt one', { instanceId: 'inst1', author: 'viewer1' });
	assert.throws(() => room.addPrompt('Chat prompt two', { instanceId: 'inst1', author: 'Viewer1' }), /Slow down/);
	clock.t += 21000;
	room.addPrompt('Chat prompt two', { instanceId: 'inst1', author: 'viewer1' });
	assert.equal(room.st.prompts.filter((p) => p.source === 'chat').length, 2);
});


test('settings are sanitized and host-only', () => {
	const { room, ids } = makeRoom(1);
	room.updateSettings(ids[0], { rounds: 999, mode: 'nonsense', liveTyping: 'yes', bogus: 1 });
	assert.equal(room.st.settings.rounds, 20);
	assert.equal(room.st.settings.mode, 'web');
	assert.equal(room.st.settings.liveTyping, true);
	assert.ok(!('bogus' in room.st.settings));
	assert.throws(() => room.updateSettings(ids[1], { rounds: 2 }), RoomError);
});


test('web mode, rounds: everyone gets equal turns and the last turn is flagged', () => {
	const { room, ids, archived } = makeRoom(2, { rounds: 2 });
	room.start(ids[0], { random: true });
	const writers = [];
	let finalSeen = 0;
	while (room.st.phase === 'story') {
		if (room.st.story.web.currentIsFinal)
			finalSeen++;
		writers.push(writeTurn(room, `line ${writers.length}`));
	}
	assert.equal(writers.length, 6);
	for (const id of ids)
		assert.equal(writers.filter((w) => w === id).length, 2);
	assert.equal(finalSeen, 1);
	assert.equal(room.st.phase, 'reveal');
	assert.equal(archived.length, 1);
	assert.equal(archived[0].lines.length, 6);
	assert.equal(room.st.archive[0].slug, archived[0].slug);
});


test('web mode, total turns: stops at T', () => {
	const { room, ids } = makeRoom(3, { endMode: 'turns', totalTurns: 5 });
	room.start(ids[0], { random: true });
	let n = 0;
	while (room.st.phase === 'story' && n < 50) {
		writeTurn(room, `x${n}`);
		n++;
	}
	assert.equal(n, 5);
});


test('web mode, manual: Final turn next ends after the next line', () => {
	const { room, ids } = makeRoom(2, { endMode: 'manual' });
	room.start(ids[0], { random: true });
	for (let i = 0; i < 7; i++)
		writeTurn(room, `x${i}`);
	assert.equal(room.st.phase, 'story');
	room.finalNext(ids[0]);

	// the current writer finishes normally; the NEXT one gets the wrap-up
	assert.equal(room.st.story.web.currentIsFinal, false);
	writeTurn(room, 'almost');
	assert.equal(room.st.story.web.currentIsFinal, true);
	writeTurn(room, 'the end');
	assert.equal(room.st.phase, 'reveal');
	assert.equal(room.st.story.lines.length, 9);
});


test('web mode: skips don\'t count and a skipped final turn passes the wrap-up on', () => {
	const { room, ids } = makeRoom(2, { endMode: 'turns', totalTurns: 3 });
	room.start(ids[0], { random: true });
	writeTurn(room, 'one');
	writeTurn(room, 'two');
	assert.equal(room.st.story.web.currentIsFinal, true);
	const skipped = room.st.story.web.current;
	room.skip(ids[0]);
	assert.equal(room.st.phase, 'story');
	assert.notEqual(room.st.story.web.current, skipped);
	assert.equal(room.st.story.web.currentIsFinal, true);
	writeTurn(room, 'three');
	assert.equal(room.st.phase, 'reveal');
	assert.equal(room.st.story.lines.length, 3);
});


test('web mode: two skips in a row marks a player away; reconnecting brings them back', () => {
	const { room, ids } = makeRoom(2, { endMode: 'manual' });
	room.start(ids[0], { random: true });
	const victim = ids[1];
	for (let guard = 0; guard < 20 && room.player(victim).status !== 'away'; guard++) {
		if (room.st.story.web.current === victim)
			room.skip(ids[0]);
		else
			writeTurn(room, 'x');
	}
	assert.equal(room.player(victim).status, 'away');
	assert.ok(!room.eligibleIds().includes(victim));
	room.connect(victim);
	assert.equal(room.player(victim).status, 'active');
});


test('web mode: the current writer leaving moves the turn on', () => {
	const { room, ids } = makeRoom(2, { endMode: 'manual' });
	room.start(ids[0], { random: true });
	writeTurn(room, 'x');
	const cur = room.st.story.web.current;
	room.leave(cur);
	assert.notEqual(room.st.story.web.current, cur);
	assert.equal(room.st.phase, 'story');
});


test('the secret: players only ever see the line handed to them', () => {
	const { room, ids } = makeRoom(2, { rounds: 2 });
	room.start(ids[0], { random: true });
	const written = [];
	while (room.st.phase === 'story') {
		const cur = room.st.story.web.current;
		for (const id of ids) {
			const v = playerView(room, id);
			const json = JSON.stringify(v);
			const expected = written.length ? written[written.length - 1] : 'A wizard loses their hat';
			if (id === cur)
				assert.equal(v.story.handoff.text, expected);
			else
				assert.equal(v.story.handoff, undefined);
			assert.equal(v.story.lines, undefined);
			assert.equal(v.story.prompt.text, 'A wizard loses their hat'); // public, shown as context

			// no earlier line may appear anywhere in a player's view
			for (const old of written.slice(0, id === cur ? -1 : undefined))
				assert.ok(!json.includes(old), `player ${id} saw "${old}"`);
		}
		const text = `secret line number ${written.length}`;
		written.push(text);
		writeTurn(room, text);
	}

	// after the reveal everyone sees everything
	assert.equal(playerView(room, ids[1]).story.lines.length, written.length);
	assert.equal(playerView(room, ids[1]).viewKey, null);
	assert.ok(playerView(room, ids[0]).viewKey);
});


test('widget view sees the whole story while it runs', () => {
	const { room, ids } = makeRoom(1, { endMode: 'manual' });
	room.start(ids[0], { random: true });
	writeTurn(room, 'first');
	writeTurn(room, 'second');
	const v = widgetView(room);
	assert.deepEqual(v.story.lines.map((l) => l.text), ['first', 'second']);
	assert.equal(v.story.prompt.text, 'A wizard loses their hat');
});


test('end now with no lines goes straight back to the lobby', () => {
	const { room, ids, archived } = makeRoom(1);
	room.start(ids[0], { random: true });
	room.endNow(ids[0]);
	assert.equal(room.st.phase, 'lobby');
	assert.equal(archived.length, 0);
});


test('pause blocks submits', () => {
	const { room, ids } = makeRoom(1, { endMode: 'manual' });
	room.start(ids[0], { random: true });
	room.setPaused(ids[0], true);
	assert.throws(() => writeTurn(room, 'x'), /paused/);
	room.setPaused(ids[0], false);
	writeTurn(room, 'x');
});


test('turn timeout submits the draft, or skips with no draft', async () => {
	const { room, ids } = makeRoom(1, { endMode: 'manual', turnTimeout: 5 });
	room.start(ids[0], { random: true });
	const first = room.st.story.web.current;
	room.setDraft(first, 'half a thought');
	room._webTimeout();
	assert.equal(room.st.story.lines[0].text, 'half a thought');
	const second = room.st.story.web.current;
	room._webTimeout();
	assert.equal(room.st.story.lines.length, 1);
	assert.notEqual(room.st.story.web.current, second);
	room.dispose();
});


// ---------------------------------------------------------------------
// Chat Toys mode
// ---------------------------------------------------------------------

/**
 * Chat Toys room with two linked chats.
 *
 * @param {number} extra
 * @param {Object} [settings]
 * @returns {Object}
 */
function ctRoom(extra = 2, settings = {}) {
	const made = makeRoom(extra, { mode: 'chattoys', rounds: 2, ...settings });
	made.room.pluginConnect('chat1', { channel: 'host', playerName: 'Host' });
	made.room.pluginConnect('chat2', { channel: 'p1', playerName: 'P1' });
	return made;
}


test('chat toys: everyone writes, chat votes, winner locks in, scores add up', () => {
	const { room, ids } = ctRoom(2);
	room.start(ids[0], { random: true });
	const ct = room.st.story.ct;
	assert.equal(ct.phase, 'write');
	assert.deepEqual([...ct.writers].sort(), [...ids].sort());

	// players see the prompt as the last line
	assert.equal(playerView(room, ids[1]).story.ct.lastLine.text, 'A wizard loses their hat');

	ids.forEach((id, i) => room.submit(id, `candidate ${i}`));
	assert.equal(ct.phase, 'vote');
	assert.deepEqual(ct.candidates.map((c) => c.label), ['A', 'B', 'C']);

	// authors hidden during the vote by default
	assert.equal(playerView(room, ids[1]).story.ct.candidates[0].author, null);

	const bLabelAuthor = ct.candidates.find((c) => c.label === 'B').playerId;
	assert.equal(room.vote('chat1', 'u1', 'b'), true);
	assert.equal(room.vote('chat1', 'u2', 'B!'), true);
	assert.equal(room.vote('chat2', 'u1', '(a)'), true);
	assert.equal(room.vote('chat2', 'u1', 'B'), true); // changed their mind
	assert.equal(room.vote('chat2', 'u9', 'z'), false);
	assert.equal(room.vote('nope', 'u1', 'A'), false);
	assert.deepEqual(room.tally().counts, { A: 0, B: 3, C: 0 });

	room.skip(ids[0]); // close the vote
	assert.equal(ct.phase, 'reveal');
	assert.equal(ct.winner.label, 'B');
	assert.equal(room.st.story.lines[0].playerId, bLabelAuthor);
	assert.deepEqual(room.st.story.scores[bLabelAuthor], { lines: 1, votes: 3 });

	room.skip(ids[0]); // end reveal -> turn 2
	assert.equal(ct.turn, 2);
	assert.equal(ct.isFinal, true);
	assert.equal(playerView(room, ids[1]).story.ct.lastLine.text, room.st.story.lines[0].text);

	ids.forEach((id) => room.submit(id, `again ${id}`));
	room.skip(ids[0]); // vote -> reveal (no votes: random pick)
	assert.equal(ct.winner.noVotes, true);
	room.skip(ids[0]); // reveal -> finished
	assert.equal(room.st.phase, 'reveal');
	assert.equal(room.st.story.lines.length, 2);
});


test('chat toys: votes outside the vote phase are ignored', () => {
	const { room, ids } = ctRoom(1);
	room.start(ids[0], { random: true });
	assert.equal(room.vote('chat1', 'u1', 'A'), false);
});


test('chat toys: one candidate skips the vote', () => {
	const { room, ids } = ctRoom(2);
	room.start(ids[0], { random: true });
	room.submit(ids[1], 'lonely line');
	room.skip(ids[0]); // close writing with one submission
	assert.equal(room.st.story.ct.phase, 'reveal');
	assert.equal(room.st.story.ct.winner.only, true);
	assert.equal(room.st.story.lines[0].text, 'lonely line');
});


test('chat toys: nobody writes -> turn passes with no line', () => {
	const { room, ids } = ctRoom(1);
	room.start(ids[0], { random: true });
	room.skip(ids[0]);
	assert.equal(room.st.story.ct.phase, 'reveal');
	assert.equal(room.st.story.ct.winner.nobodyWrote, true);
	assert.equal(room.st.story.lines.length, 0);
});


test('chat toys: pairs mode only lets the pair write', () => {
	const { room, ids } = ctRoom(3, { writersMode: 'pairs' });
	room.start(ids[0], { random: true });
	const ct = room.st.story.ct;
	assert.equal(ct.writers.length, 2);
	const outsider = ids.find((id) => !ct.writers.includes(id));
	assert.throws(() => room.submit(outsider, 'hi'), /not writing/);
	ct.writers.forEach((id) => room.submit(id, `from ${id}`));
	assert.equal(ct.phase, 'vote');
	assert.equal(ct.candidates.length, 2);
	assert.equal(room.vote('chat1', 'u', 'C'), false); // only A/B in play
});


test('chat toys: equal weighting', () => {
	const { room, ids } = ctRoom(1, { voteWeighting: 'equal' });
	room.start(ids[0], { random: true });
	ids.forEach((id, i) => room.submit(id, `c${i}`));
	for (let i = 0; i < 10; i++)
		room.vote('chat1', `big${i}`, 'A');
	room.vote('chat2', 'small1', 'B');
	const t = room.tally();
	assert.equal(t.counts.A, 10);
	assert.equal(t.scores.A, 50);
	assert.equal(t.scores.B, 50);
});


test('chat toys: resumes the phase clock after a restart', () => {
	const { room, ids, clock } = ctRoom(1);
	room.start(ids[0], { random: true });
	const snapshot = JSON.parse(JSON.stringify(room.toJSON()));
	room.dispose();
	const again = Room.fromJSON(snapshot, {}, { now: () => clock.t, rng: () => 0 });
	assert.ok(again._timer, 'timer re-armed');
	assert.equal(again.st.story.ct.phase, 'write');
	again.dispose();
});
