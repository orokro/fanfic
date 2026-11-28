<!--
	StoryPage.vue
	-------------

	/s/:slug - read-only page for a finished story (share links).
-->
<template>
	<div class="story-page">
		<div v-if="error" class="card tape notice">
			<h2>📭 Story not found</h2>
			<p>{{ error }}</p>
			<RouterLink to="/" class="btn primary">Make your own</RouterLink>
		</div>

		<template v-else-if="story">
			<div class="head">
				<p class="faint small">A {{ story.mode === 'chattoys' ? 'chat-voted' : 'round-robin' }} story by {{ writers }} · {{ date }}</p>
				<button class="btn small" @click="copyStory">📋 Copy as text</button>
			</div>
			<div class="card page">
				<StoryScroll :prompt="story.prompt" :lines="story.lines" :auto-scroll="false" />
			</div>
			<Scoreboard v-if="story.mode === 'chattoys' && scores.length" class="card scores" :scores="scores" :lines="story.lines" />
			<p class="center cta">
				<RouterLink to="/" class="btn yellow">✏️ Write one with your friends</RouterLink>
			</p>
		</template>

		<div v-else class="loading">Unfolding the note…</div>
	</div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import StoryScroll from '../components/shared/StoryScroll.vue';
import Scoreboard from '../components/shared/Scoreboard.vue';
import { copyText } from '../lib/copy.js';
import { api } from '../lib/api.js';

const props = defineProps({
	slug: { type: String, required: true },
});

const story = ref(null);
const error = ref('');

onMounted(async () => {
	try {
		const res = await api(`/api/stories/${encodeURIComponent(props.slug)}`);
		if (!res.ok)
			throw new Error(res.error);
		story.value = res.story;
		document.title = `${res.story.prompt.text.slice(0, 60)} · Fanfic Collab`;
	}
	catch (e) {
		error.value = e.message || 'Couldn\'t load that story.';
	}
});

const writers = computed(() => (story.value?.players || []).map((p) => `${p.emoji} ${p.name}`).join(', '));
const date = computed(() => (story.value ? new Date(story.value.endedAt).toLocaleDateString(undefined, { dateStyle: 'medium' }) : ''));

const scores = computed(() => {
	const s = story.value;
	if (!s?.scores)
		return [];
	return Object.entries(s.scores)
		.map(([playerId, sc]) => {
			const p = s.players.find((x) => x.id === playerId) || {};
			return { playerId, name: p.name || '?', emoji: p.emoji || '✏️', color: p.color || '#888', ...sc };
		})
		.sort((a, b) => (b.lines - a.lines) || (b.votes - a.votes));
});

/** Copy the story as plain text. */
async function copyStory() {
	const s = story.value;
	await copyText(`${s.prompt.text}\n\n${s.lines.map((l) => `${l.text}  (${l.name})`).join('\n')}\n`);
}
</script>

<style scoped>
.story-page {
	max-width: 820px;
	margin: 0 auto;
}

.head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 1rem;
	flex-wrap: wrap;
	margin: 0.6rem 0 1rem;
}

.small {
	font-size: 0.9rem;
	margin: 0;
}

.page {
	padding: 1.6rem 1.8rem;
}

.scores {
	margin-top: 1.6rem;
}

.cta {
	margin-top: 2.2rem;
}

.notice {
	max-width: 460px;
	margin: 3rem auto;
	text-align: center;
}

.loading {
	font-family: var(--font-display);
	font-size: 1.3rem;
	text-align: center;
	padding: 4rem 0;
}
</style>
