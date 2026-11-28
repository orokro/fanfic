<!--
	Scoreboard.vue
	--------------

	Chat Toys mode scores: lines chosen and total votes per writer, plus a
	few silly awards computed from the story.
-->
<template>
	<div class="scoreboard" :class="{ compact }">
		<h3 v-if="title" class="title">{{ title }}</h3>
		<ol class="rows">
			<li v-for="(s, i) in scores" :key="s.playerId" class="row-item" :style="{ '--c': s.color }">
				<span class="place">{{ MEDALS[i] || i + 1 }}</span>
				<span class="emoji">{{ s.emoji }}</span>
				<span class="name">{{ s.name }}</span>
				<span class="stat"><b>{{ s.lines }}</b> {{ s.lines === 1 ? 'line' : 'lines' }}</span>
				<span class="stat"><b>{{ s.votes }}</b> {{ s.votes === 1 ? 'vote' : 'votes' }}</span>
			</li>
		</ol>
		<div v-if="awards.length && showAwards" class="awards">
			<div v-for="a in awards" :key="a.title" class="award">
				<span class="award-icon">{{ a.icon }}</span>
				<span><b>{{ a.title }}</b><br><span class="muted">{{ a.who }}</span></span>
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed } from 'vue';

const MEDALS = ['🥇', '🥈', '🥉'];

const props = defineProps({
	/** [{ playerId, name, emoji, color, lines, votes }] best first */
	scores: { type: Array, default: () => [] },
	/** Story lines (for awards). */
	lines: { type: Array, default: () => [] },
	title: { type: String, default: 'Scoreboard' },
	showAwards: { type: Boolean, default: true },
	compact: { type: Boolean, default: false },
});

const awards = computed(() => {
	const out = [];
	if (!props.scores.length)
		return out;

	const byVotes = [...props.scores].sort((a, b) => b.votes - a.votes)[0];
	if (byVotes?.votes > 0)
		out.push({ icon: '📣', title: 'Crowd Favourite', who: `${byVotes.emoji} ${byVotes.name} (${byVotes.votes} votes)` });

	const longest = [...props.lines].sort((a, b) => b.text.length - a.text.length)[0];
	if (longest)
		out.push({ icon: '📜', title: 'Most Words', who: `${longest.emoji} ${longest.name}` });

	const lastLine = props.lines[props.lines.length - 1];
	if (lastLine)
		out.push({ icon: '🎬', title: 'The Closer', who: `${lastLine.emoji} ${lastLine.name}` });

	return out;
});
</script>

<style scoped>
.title {
	font-size: 1.3rem;
}

.rows {
	list-style: none;
	margin: 0;
	padding: 0;
}

.row-item {
	display: grid;
	grid-template-columns: 2rem 1.8rem 1fr auto auto;
	align-items: center;
	gap: 0.5rem;
	padding: 0.4rem 0.6rem;
	border-left: 5px solid var(--c);
	background: rgba(255, 255, 255, 0.7);
	border-radius: 0 10px 10px 0;
	margin-bottom: 0.35rem;
}

.place {
	font-size: 1.2rem;
	text-align: center;
	font-weight: 800;
}

.emoji {
	font-size: 1.25rem;
}

.name {
	font-weight: 800;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.stat {
	font-size: 0.9rem;
	white-space: nowrap;
}

.stat b {
	font-family: var(--font-display);
	font-size: 1.1rem;
}

.awards {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
	gap: 0.6rem;
	margin-top: 0.9rem;
}

.award {
	display: flex;
	gap: 0.5rem;
	align-items: center;
	background: var(--sticky);
	border: 2px solid var(--ink);
	border-radius: 10px;
	padding: 0.45rem 0.6rem;
	font-size: 0.9rem;
	line-height: 1.25;
}

.award-icon {
	font-size: 1.5rem;
}

.compact .row-item {
	grid-template-columns: 1.6rem 1.5rem 1fr auto auto;
	padding: 0.25rem 0.5rem;
	font-size: 0.9rem;
}
</style>
