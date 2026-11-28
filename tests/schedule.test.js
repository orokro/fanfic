/*
	schedule.test.js
	----------------

	Turn order maths: rounds, the no-back-to-back shuffle rule, turn shares
	and Chat Toys pairs.
*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRound, turnShares, plannedTurns, nextPair, shuffle } from '../server/rooms/schedule.js';

/**
 * Seeded rng(n) for repeatable shuffles (mulberry32).
 *
 * @param {number} seed
 * @returns {Function}
 */
function seeded(seed) {
	let a = seed >>> 0;
	return (n) => {
		a = (a + 0x6D2B79F5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
		return Math.floor(r * n);
	};
}

const P = ['a', 'b', 'c', 'd', 'e'];


test('shuffle keeps every element', () => {
	const out = shuffle(P, seeded(1));
	assert.deepEqual([...out].sort(), [...P].sort());
});


test('fixed order repeats the lobby order', () => {
	assert.deepEqual(buildRound(P, { shuffle: false, lastWriter: 'e', rng: seeded(1) }), P);
});


test('fixed order never starts with the person who just wrote', () => {
	assert.deepEqual(buildRound(['a', 'b', 'c'], { shuffle: false, lastWriter: 'a', rng: seeded(1) }), ['b', 'c', 'a']);
});


test('shuffled rounds never start with the previous round\'s last writer', () => {
	for (let seed = 0; seed < 500; seed++) {
		const rng = seeded(seed);
		let last = null;
		for (let r = 0; r < 6; r++) {
			const order = buildRound(P, { shuffle: true, lastWriter: last, rng });
			assert.equal(order.length, P.length);
			assert.notEqual(order[0], last, `seed ${seed} round ${r}`);
			last = order[order.length - 1];
		}
	}
});


test('two players alternate strictly when shuffled', () => {
	const rng = seeded(7);
	let last = null;
	const seq = [];
	for (let r = 0; r < 10; r++) {
		const order = buildRound(['x', 'y'], { shuffle: true, lastWriter: last, rng });
		seq.push(...order);
		last = order[1];
	}
	for (let i = 1; i < seq.length; i++)
		assert.notEqual(seq[i], seq[i - 1]);
});


test('turn shares split uneven totals', () => {
	assert.deepEqual(turnShares(10, 4), [3, 3, 2, 2]);
	assert.deepEqual(turnShares(12, 4), [3, 3, 3, 3]);
	assert.deepEqual(turnShares(2, 3), [1, 1, 0]);
});


test('planned turns per end mode', () => {
	assert.equal(plannedTurns({ endMode: 'rounds', rounds: 3 }, 4, 'web'), 12);
	assert.equal(plannedTurns({ endMode: 'rounds', rounds: 3 }, 4, 'chattoys'), 3);
	assert.equal(plannedTurns({ endMode: 'turns', totalTurns: 9 }, 4, 'web'), 9);
	assert.equal(plannedTurns({ endMode: 'manual' }, 4, 'web'), null);
});


test('pairs: 2 players always both write', () => {
	const st = { queue: [], last: [] };
	for (let i = 0; i < 4; i++)
		assert.deepEqual(nextPair(st, ['x', 'y'], { shuffle: true, rng: seeded(i) }).sort(), ['x', 'y']);
});


test('pairs: with 4+ players nobody writes two turns in a row, and turns stay even', () => {
	for (const n of [4, 5, 6, 7]) {
		for (const doShuffle of [false, true]) {
			const ids = P.concat(['f', 'g']).slice(0, n);
			const st = { queue: [], last: [] };
			const rng = seeded(n * 31 + (doShuffle ? 1 : 0));
			const counts = Object.fromEntries(ids.map((id) => [id, 0]));
			let prev = [];
			const turns = n * 10;
			for (let t = 0; t < turns; t++) {
				const pair = nextPair(st, ids, { shuffle: doShuffle, rng });
				assert.equal(pair.length, 2);
				assert.notEqual(pair[0], pair[1]);
				for (const id of pair) {
					assert.ok(!prev.includes(id), `n=${n} shuffle=${doShuffle} turn ${t}: ${id} wrote twice in a row`);
					counts[id]++;
				}
				prev = pair;
			}
			const values = Object.values(counts);
			assert.ok(Math.max(...values) - Math.min(...values) <= 2, `n=${n} shuffle=${doShuffle} uneven: ${JSON.stringify(counts)}`);
		}
	}
});


test('pairs: 3 players still produce valid pairs', () => {
	const st = { queue: [], last: [] };
	for (let t = 0; t < 12; t++) {
		const pair = nextPair(st, ['a', 'b', 'c'], { shuffle: false, rng: seeded(t) });
		assert.equal(pair.length, 2);
		assert.notEqual(pair[0], pair[1]);
	}
});


test('pairs: drops players who left', () => {
	const st = { queue: [], last: [] };
	nextPair(st, ['a', 'b', 'c', 'd', 'e'], { shuffle: false, rng: seeded(1) });
	const pair = nextPair(st, ['a', 'b', 'e'], { shuffle: false, rng: seeded(1) });
	for (const id of pair)
		assert.ok(['a', 'b', 'e'].includes(id));
});
