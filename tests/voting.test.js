/*
	voting.test.js
	--------------

	Vote counting, equal-per-channel weighting, ties, empty votes, and the
	shared vote-choice normalizer (casing and punctuation).
*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countVotes, weightedScores, pickWinner } from '../server/rooms/voting.js';
import { normalizeVoteChoice } from '../shared/protocol.js';

const L = ['A', 'B', 'C'];


test('normalizeVoteChoice handles casing and punctuation', () => {
	for (const raw of ['b', 'B', ' b ', 'B!', '"b"', '(b)', "'B'", '*b*', 'b.', '[B]'])
		assert.equal(normalizeVoteChoice(raw), 'B', raw);
	for (const raw of ['bb', 'z', 'i', '', '  ', 'b c', '1', null, undefined, 42, 'hello'])
		assert.equal(normalizeVoteChoice(raw), null, String(raw));
	assert.equal(normalizeVoteChoice('h'), 'H');
});


test('raw counts', () => {
	const votes = { chatA: { u1: 'A', u2: 'B', u3: 'A' }, chatB: { u1: 'C' } };
	assert.deepEqual(countVotes(votes, L), { A: 2, B: 1, C: 1 });
	assert.deepEqual(weightedScores(votes, L, 'raw'), { A: 2, B: 1, C: 1 });
});


test('votes for labels not in play are ignored', () => {
	assert.deepEqual(countVotes({ c: { u: 'D' } }, L), { A: 0, B: 0, C: 0 });
});


test('equal weighting gives each chat the same pull', () => {
	// a big chat all-in on A, a small chat all-in on B: dead even
	const big = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`u${i}`, 'A']));
	const votes = { big, small: { s1: 'B', s2: 'B' } };
	const s = weightedScores(votes, L, 'equal');
	assert.equal(s.A, 50);
	assert.equal(s.B, 50);
	assert.equal(s.C, 0);
});


test('equal weighting ignores chats that did not vote', () => {
	const s = weightedScores({ a: { u: 'A' }, b: {} }, L, 'equal');
	assert.equal(s.A, 100);
});


test('pickWinner: clear winner', () => {
	assert.deepEqual(pickWinner({ A: 1, B: 5, C: 2 }, () => 0), { label: 'B', tie: false, noVotes: false });
});


test('pickWinner: tie is random among the tied', () => {
	const seen = new Set();
	for (let i = 0; i < 2; i++)
		seen.add(pickWinner({ A: 3, B: 3, C: 1 }, () => i).label);
	assert.deepEqual([...seen].sort(), ['A', 'B']);
	assert.equal(pickWinner({ A: 3, B: 3, C: 1 }, () => 0).tie, true);
});


test('pickWinner: no votes picks any candidate', () => {
	const r = pickWinner({ A: 0, B: 0, C: 0 }, () => 2);
	assert.equal(r.label, 'C');
	assert.equal(r.noVotes, true);
});
