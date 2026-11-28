/*
	voting.js
	---------

	Chat Toys mode vote maths, as pure functions (tested in
	tests/voting.test.js).

	Votes are stored per plugin instance (one per connected chat) and per
	voter, so a viewer changing their vote replaces it and the same viewer in
	two chats counts once in each:

	  votes = { [instanceId]: { [voterKey]: 'A' | 'B' | ... } }

	Weighting:
	  raw    every vote counts once; a big chat counts for more
	  equal  each chat's votes become percentages, averaged over the chats
	         that voted, so every channel has the same pull
*/

/**
 * Raw vote counts per label.
 *
 * @param {Object} votes - { instanceId: { voter: label } }
 * @param {Array<string>} labels - labels in play
 * @returns {Object<string, number>} { A: 3, B: 1 }
 */
export function countVotes(votes, labels) {
	const counts = Object.fromEntries(labels.map((l) => [l, 0]));
	for (const byVoter of Object.values(votes || {}))
		for (const label of Object.values(byVoter))
			if (label in counts)
				counts[label]++;
	return counts;
}


/**
 * Weighted score per label (what decides the winner).
 * Raw: the counts. Equal: average share per voting chat, as 0-100.
 *
 * @param {Object} votes - { instanceId: { voter: label } }
 * @param {Array<string>} labels
 * @param {string} weighting - 'raw' | 'equal'
 * @returns {Object<string, number>}
 */
export function weightedScores(votes, labels, weighting) {
	if (weighting !== 'equal')
		return countVotes(votes, labels);

	const scores = Object.fromEntries(labels.map((l) => [l, 0]));
	const chats = Object.values(votes || {})
		.map((byVoter) => Object.values(byVoter).filter((l) => l in scores))
		.filter((list) => list.length > 0);

	if (chats.length === 0)
		return scores;

	for (const list of chats)
		for (const label of list)
			scores[label] += 100 / list.length / chats.length;

	for (const l of labels)
		scores[l] = Math.round(scores[l] * 10) / 10;
	return scores;
}


/**
 * Pick the winning label.
 *
 * @param {Object<string, number>} scores - weighted scores
 * @param {Function} rng - rng(n) -> [0, n)
 * @returns {{ label: string|null, tie: boolean, noVotes: boolean }}
 */
export function pickWinner(scores, rng) {
	const labels = Object.keys(scores);
	if (labels.length === 0)
		return { label: null, tie: false, noVotes: true };

	const best = Math.max(...labels.map((l) => scores[l]));
	if (best <= 0)
		return { label: labels[rng(labels.length)], tie: false, noVotes: true };

	const top = labels.filter((l) => scores[l] === best);
	return { label: top[rng(top.length)], tie: top.length > 1, noVotes: false };
}
