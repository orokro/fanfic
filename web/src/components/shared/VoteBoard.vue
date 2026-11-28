<!--
	VoteBoard.vue
	-------------

	Chat Toys candidates as sticky notes slapped on a corkboard, each with a
	big letter, the line, and a marker-stroke tally bar. During the reveal
	the winner grows and the others fade.
-->
<template>
	<div class="vote-board" :class="[phase, { compact }]">
		<div
			v-for="(c, i) in candidates"
			:key="c.label"
			class="note pop-in"
			:class="{ winner: isWinner(c), loser: winnerLabel && !isWinner(c), mine: c.mine }"
			:style="{ '--tilt': `${TILTS[i % TILTS.length]}deg`, '--bg': BGS[i % BGS.length], animationDelay: `${i * 90}ms` }"
		>
			<div class="head">
				<span class="label">{{ c.label }}</span>
				<span v-if="c.mine" class="chip mine-chip">yours</span>
				<span v-if="c.author" class="author" :style="{ color: c.author.color }">{{ c.author.emoji }} {{ c.author.name }}</span>
			</div>
			<p class="text">{{ c.text }}</p>
			<div v-if="tally" class="bar-wrap">
				<div class="bar" :style="{ width: `${barPct(c.label)}%` }" />
				<span class="count">{{ countText(c.label) }}</span>
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed } from 'vue';

const TILTS = [-2.2, 1.6, -1.1, 2.4, -1.8, 1.2, -2.6, 0.9];
const BGS = ['var(--sticky)', 'var(--sticky-pink)', 'var(--sticky-blue)', 'var(--sticky-green)'];

const props = defineProps({
	/** [{ label, text, mine?, author? }] */
	candidates: { type: Array, default: () => [] },
	/** { counts, scores, weighting, voters } */
	tally: { type: Object, default: null },
	/** 'vote' | 'reveal' */
	phase: { type: String, default: 'vote' },
	/** Winner record during the reveal. */
	winner: { type: Object, default: null },
	compact: { type: Boolean, default: false },
});

const winnerLabel = computed(() => (props.phase === 'reveal' ? props.winner?.label : null));

/**
 * @param {Object} c - candidate
 * @returns {boolean}
 */
function isWinner(c) {
	return winnerLabel.value === c.label;
}

/**
 * Bar width for a label, relative to the leader.
 *
 * @param {string} label
 * @returns {number} 0-100
 */
function barPct(label) {
	const scores = props.tally?.scores || {};
	const best = Math.max(0, ...Object.values(scores));
	return best > 0 ? Math.round((scores[label] / best) * 100) : 0;
}

/**
 * Text beside a bar: votes, plus the weighted share in equal mode.
 *
 * @param {string} label
 * @returns {string}
 */
function countText(label) {
	const n = props.tally?.counts?.[label] || 0;
	const votes = `${n} ${n === 1 ? 'vote' : 'votes'}`;
	if (props.tally?.weighting === 'equal')
		return `${votes} · ${Math.round(props.tally.scores[label] || 0)}%`;
	return votes;
}
</script>

<style scoped>
.vote-board {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
	gap: 1rem;
}

.compact {
	grid-template-columns: 1fr;
	gap: 0.55rem;
}

.note {
	background: var(--bg);
	border: 2.5px solid var(--ink);
	border-radius: 4px 4px 16px 4px;
	box-shadow: 3px 3px 0 var(--ink);
	padding: 0.7rem 0.9rem 0.8rem;
	transform: rotate(var(--tilt));
	transition: transform 0.4s cubic-bezier(0.2, 0.9, 0.3, 1.3), opacity 0.4s, filter 0.4s;
}

.compact .note {
	transform: none;
	padding: 0.45rem 0.7rem 0.55rem;
}

.head {
	display: flex;
	align-items: center;
	gap: 0.5rem;
	margin-bottom: 0.3rem;
}

.label {
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 1.5rem;
	width: 2.1rem;
	height: 2.1rem;
	border-radius: 50%;
	border: 2.5px solid var(--ink);
	background: #fff;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex: none;
}

.compact .label {
	font-size: 1.1rem;
	width: 1.6rem;
	height: 1.6rem;
}

.author {
	font-weight: 800;
	font-size: 0.85rem;
	filter: brightness(0.8);
}

.mine-chip {
	font-size: 0.7rem;
}

.text {
	font-size: 1.05rem;
	line-height: 1.35;
	margin: 0 0 0.5rem;
	overflow-wrap: anywhere;
}

.compact .text {
	font-size: 0.95rem;
	margin-bottom: 0.35rem;
}

.bar-wrap {
	position: relative;
	height: 1.4rem;
	background: rgba(255, 255, 255, 0.6);
	border: 2px solid var(--ink);
	border-radius: 999px;
	overflow: hidden;
}

.bar {
	height: 100%;
	background: repeating-linear-gradient(-45deg, var(--accent), var(--accent) 8px, var(--accent-dark) 8px, var(--accent-dark) 16px);
	transition: width 0.4s cubic-bezier(0.2, 0.9, 0.3, 1.1);
}

.count {
	position: absolute;
	inset: 0;
	text-shadow: 0 0 3px var(--paper, #fff), 0 0 3px var(--paper, #fff);
	display: flex;
	align-items: center;
	justify-content: center;
	font-size: 0.8rem;
	font-weight: 800;
}

.winner {
	transform: rotate(0deg) scale(1.06);
	z-index: 1;
	box-shadow: 0 0 0 4px var(--yellow), 5px 5px 0 var(--ink);
}

.loser {
	opacity: 0.45;
	filter: grayscale(0.7);
	transform: rotate(var(--tilt)) scale(0.95);
}
</style>
