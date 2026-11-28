/*
	schedule.js
	-----------

	Turn order maths, as pure functions (unit tested in tests/schedule.test.js).

	The schedule is built one round at a time, never all up front, so players
	joining, leaving or being kicked mid-story only change the next round.

	  Web mode       one writer per turn, round-robin through the round order.
	  Chat Toys mode everyone writes every turn, or a round-robin pair.

	Every function that shuffles takes an rng(n) -> [0, n) so tests can be
	deterministic.
*/

/**
 * Fisher-Yates shuffle (returns a new array).
 *
 * @param {Array} list
 * @param {Function} rng - rng(n) returns an integer in [0, n)
 * @returns {Array}
 */
export function shuffle(list, rng) {
	const out = list.slice();
	for (let i = out.length - 1; i > 0; i--) {
		const j = rng(i + 1);
		[out[i], out[j]] = [out[j], out[i]];
	}
	return out;
}


/**
 * Build the order for one round.
 *
 * Fixed: the lobby order. Shuffle: a random order where the first writer is
 * never the previous round's last writer (so nobody writes twice in a row).
 * With 2 players that forces strict alternation; with 1 the rule is skipped.
 *
 * @param {Array<string>} ids - active player ids in lobby order
 * @param {Object} opts
 * @param {boolean} opts.shuffle - shuffle this round
 * @param {string|null} opts.lastWriter - who wrote the previous turn
 * @param {Function} opts.rng - rng(n)
 * @returns {Array<string>}
 */
export function buildRound(ids, { shuffle: doShuffle, lastWriter, rng }) {
	if (!doShuffle)
		return rotateAwayFrom(ids.slice(), lastWriter);

	const order = shuffle(ids, rng);
	if (order.length > 1 && order[0] === lastWriter) {
		const swapWith = 1 + rng(order.length - 1);
		[order[0], order[swapWith]] = [order[swapWith], order[0]];
	}
	return order;
}


/**
 * Fixed order normally just repeats, but if the round would start with the
 * person who just wrote (possible after a mid-round join/leave), move them
 * to the end.
 *
 * @param {Array<string>} order
 * @param {string|null} lastWriter
 * @returns {Array<string>}
 */
function rotateAwayFrom(order, lastWriter) {
	if (order.length > 1 && order[0] === lastWriter)
		order.push(order.shift());
	return order;
}


/**
 * How many turns each lobby position gets for a total-turns story, for the
 * lobby warning ("Alice and Bob get 3, Cara and Dan get 2").
 *
 * @param {number} totalTurns
 * @param {number} playerCount
 * @returns {Array<number>} turns per position, in lobby order
 */
export function turnShares(totalTurns, playerCount) {
	if (playerCount <= 0)
		return [];
	const base = Math.floor(totalTurns / playerCount);
	const extra = totalTurns % playerCount;
	return Array.from({ length: playerCount }, (_, i) => base + (i < extra ? 1 : 0));
}


/**
 * Total turns a story will have, or null when the host ends it by hand.
 * Rounds mode is counted in rounds (see isFinalWebTurn), so this is only an
 * estimate for display there.
 *
 * @param {Object} settings - room settings
 * @param {number} playerCount
 * @param {string} mode - 'web' | 'chattoys'
 * @returns {number|null}
 */
export function plannedTurns(settings, playerCount, mode) {
	if (settings.endMode === 'manual')
		return null;
	if (settings.endMode === 'turns')
		return settings.totalTurns;

	// rounds: in Web mode each player gets `rounds` turns; in Chat Toys
	// mode everyone writes every turn, so a "round" is one turn.
	return mode === 'web' ? settings.rounds * Math.max(1, playerCount) : settings.rounds;
}


/**
 * Take the next Chat Toys pair from a queue of round orders.
 *
 * The queue holds the rest of the current round order; when it runs low a
 * fresh round is appended (shuffled or fixed). With 4+ players neither
 * member of the new pair was in the previous pair. With 2 players both
 * always write; with 3 an overlap is unavoidable.
 *
 * @param {Object} state - { queue: Array<string>, last: Array<string> } (mutated)
 * @param {Array<string>} ids - active player ids in lobby order
 * @param {Object} opts
 * @param {boolean} opts.shuffle
 * @param {Function} opts.rng
 * @returns {Array<string>} one or two player ids
 */
export function nextPair(state, ids, { shuffle: doShuffle, rng }) {
	if (ids.length <= 2) {
		state.queue = [];
		state.last = ids.slice();
		return ids.slice();
	}

	// forget anyone who's no longer active
	state.queue = (state.queue || []).filter((id) => ids.includes(id));
	const last = (state.last || []).filter((id) => ids.includes(id));

	const pair = [];
	let guard = 0;
	while (pair.length < 2 && guard++ < 10) {

		// top up with a new round when we can't fill the pair from the queue
		if (state.queue.filter((id) => !pair.includes(id)).length === 0) {
			const round = doShuffle ? shuffle(ids, rng) : ids.slice();
			state.queue.push(...round);
		}

		// prefer someone who didn't write last turn (only possible with 4+)
		const avoid = ids.length >= 4 ? last : [];
		let idx = state.queue.findIndex((id) => !pair.includes(id) && !avoid.includes(id));
		if (idx === -1)
			idx = state.queue.findIndex((id) => !pair.includes(id));
		if (idx === -1)
			continue;

		pair.push(state.queue.splice(idx, 1)[0]);
	}

	state.last = pair.slice();
	return pair;
}
