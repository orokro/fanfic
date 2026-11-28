<!--
	RevealView.vue
	--------------

	The big reveal: the whole story types itself out, line by line, in each
	author's colour. Confetti at the end. Then copy / share, and the host
	takes everyone back to the lobby.
-->
<template>
	<div class="reveal">
		<div class="reveal-head">
			<h1 class="title">📖 The story so far… is <em>finished!</em></h1>
			<div class="row">
				<button v-if="!done" class="btn small" @click="scroll?.finishReveal()">⏩ Skip to the end</button>
				<button class="btn small" @click="copyStory">📋 Copy as text</button>
				<button class="btn small blue" @click="copyLink">🔗 Share link</button>
				<button v-if="me.isHost" class="btn small primary" @click="store.backToLobby()">↩ Back to the lobby</button>
			</div>
		</div>

		<div class="page card">
			<StoryScroll
				ref="scroll"
				:prompt="story.prompt"
				:lines="story.lines"
				:reveal="true"
				:auto-scroll="false"
				empty-text="Nothing was written. Tragic."
				@done="onDone"
			/>
			<div v-if="done" class="stamp">A MASTERPIECE<br><small>(probably)</small></div>
		</div>

		<Scoreboard v-if="done && story.mode === 'chattoys' && story.scores?.length" class="card scores fade-up" :scores="story.scores" :lines="story.lines" />

		<p v-if="!me.isHost" class="faint center wait">Waiting for the host to start the next one…</p>

		<Confetti v-if="done" :fire="confettiShots" />
	</div>
</template>

<script setup>
import { computed, inject, onMounted, ref } from 'vue';
import { ROOM_KEY } from '../../lib/roomStore.js';
import { copyText } from '../../lib/copy.js';
import { fanfare } from '../../lib/sound.js';
import StoryScroll from '../shared/StoryScroll.vue';
import Scoreboard from '../shared/Scoreboard.vue';
import Confetti from '../shared/Confetti.vue';

const store = inject(ROOM_KEY);
const view = computed(() => store.state.view);
const me = computed(() => view.value.me);
const story = computed(() => view.value.story);

const scroll = ref(null);
const done = ref(false);
const confettiShots = ref(0);

onMounted(() => fanfare());

/** Reveal finished. */
function onDone() {
	if (done.value)
		return;
	done.value = true;
	fanfare();
}

/**
 * The story as plain text.
 *
 * @returns {string}
 */
function asText() {
	const s = story.value;
	const body = s.lines.map((l) => `${l.text}  (${l.name})`).join('\n');
	return `${s.prompt.text}\n\n${body}\n`;
}

/** Copy the story text. */
async function copyStory() {
	const ok = await copyText(asText());
	store.toast(ok ? 'Story copied!' : 'Couldn\'t copy.', ok ? 'good' : 'error');
}

/** Copy the share link. */
async function copyLink() {
	const url = `${window.location.origin}/s/${story.value.slug}`;
	const ok = await copyText(url);
	store.toast(ok ? 'Share link copied!' : url, ok ? 'good' : 'info');
}
</script>

<style scoped>
.reveal {
	max-width: 880px;
	margin: 0 auto;
}

.reveal-head {
	display: flex;
	flex-direction: column;
	gap: 0.7rem;
	margin: 0.6rem 0 1.4rem;
}

.title {
	font-size: clamp(1.8rem, 4vw, 2.6rem);
	margin: 0;
}

.title em {
	color: var(--accent);
	font-style: normal;
}

.page {
	position: relative;
	padding: 1.6rem 1.8rem;
	min-height: 260px;
}

.stamp {
	position: absolute;
	right: 22px;
	bottom: 18px;
	transform: rotate(-12deg);
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 1.4rem;
	color: var(--accent);
	border: 4px solid var(--accent);
	border-radius: 10px;
	padding: 0.2rem 0.7rem;
	text-align: center;
	line-height: 1;
	opacity: 0.85;
	animation: stamp 0.35s cubic-bezier(0.2, 0.9, 0.3, 1.4) both;
	pointer-events: none;
}

.stamp small {
	font-size: 0.7rem;
}

@keyframes stamp {
	0% { transform: rotate(-12deg) scale(3); opacity: 0; }
	100% { transform: rotate(-12deg) scale(1); opacity: 0.85; }
}

.scores {
	margin-top: 1.8rem;
}

.wait {
	margin-top: 2rem;
}
</style>
