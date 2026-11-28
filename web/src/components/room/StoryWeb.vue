<!--
	StoryWeb.vue
	------------

	Web mode (round-robin). Three views:
	  my turn   the note unfolds with the prompt or the previous line, plus
	            a box to write the next one
	  up next   "You're next!" while someone else writes
	  waiting   who's writing now (with typing dots)

	The player never receives earlier lines (the server only hands over the
	one line), so there's nothing to hide here, just nothing to show.
-->
<template>
	<div class="story-web">
		<div class="topbar">
			<div class="progress">
				<span class="turn-count">{{ progressText }}</span>
				<span v-if="web.round" class="faint"> · round {{ web.round }}</span>
			</div>
			<div class="order-strip" aria-label="Writers">
				<div
					v-for="p in activePlayers"
					:key="p.id"
					class="strip-item"
					:class="{ current: p.id === web.current?.id, next: p.id === web.upNext }"
				>
					<Avatar :player="p" :size="36" :dim="!p.connected" :wobble="p.id === web.current?.id" :ring="p.id === web.current?.id" />
					<span v-if="p.id === web.upNext" class="next-tag">next</span>
				</div>
			</div>
		</div>

		<HostControls v-if="me.isHost" class="host" :nudge-skip="writerDropped" />

		<div v-if="story.paused" class="paused-banner">⏸ The host paused the game</div>

		<!-- ======== MY TURN ======== -->
		<section v-if="isMyTurn" :key="`turn-${web.turnsDone}`" class="my-turn">
			<div v-if="web.currentIsFinal" class="final-banner pop-in">🏁 Final line: wrap it up!</div>

			<div class="note-card">
				<span class="note-label">{{ story.handoff?.kind === 'prompt' ? '📜 The story begins with this prompt…' : '📨 The line before yours was…' }}</span>
				<p class="note-text">{{ story.handoff?.text }}</p>
				<span class="fold" />
			</div>

			<form class="write" @submit.prevent="submit">
				<label class="write-label" for="line-input">
					{{ story.handoff?.kind === 'prompt' ? 'Write the first line of the story:' : 'Write the next line:' }}
				</label>
				<textarea
					id="line-input"
					ref="input"
					v-model="text"
					class="input line-input"
					:maxlength="maxLen"
					rows="3"
					placeholder="And then…"
					@keydown.enter.exact.prevent="submit"
					@input="onType"
				/>
				<div class="row">
					<span class="counter" :class="{ near: text.length > maxLen * 0.9 }">{{ text.length }} / {{ maxLen }}</span>
					<Countdown v-if="web.turnEndsAt" :ends-at="web.turnEndsAt" :total="settings.turnTimeout" :paused="story.paused" :size="44" />
					<span class="grow" />
					<span class="faint hint">Enter to send · Shift+Enter for a new line</span>
					<button class="btn primary big" :disabled="!text.trim() || sending || story.paused">
						{{ sending ? 'Passing…' : (web.currentIsFinal ? 'Finish the story ✨' : 'Pass the note ✉️') }}
					</button>
				</div>
			</form>
		</section>

		<!-- ======== WAITING ======== -->
		<section v-else class="waiting">
			<div v-if="amNext" class="next-banner pop-in">👀 You're next! Get ready…</div>

			<div class="writer-card card">
				<Avatar :player="web.current" :size="96" wobble ring />
				<h2 class="writing-title">
					<span :style="{ color: web.current?.color }">{{ web.current?.name }}</span>
					{{ web.currentIsFinal ? 'is writing the final line' : 'is writing' }}
					<span class="dots" :class="{ active: isTyping }"><i>.</i><i>.</i><i>.</i></span>
				</h2>
				<p class="quip faint">{{ quip }}</p>
				<p v-if="writerDropped" class="dropped">📡 {{ web.current?.name }} seems to have dropped.<template v-if="me.isHost"> You can skip them.</template></p>
				<Countdown v-if="web.turnEndsAt" :ends-at="web.turnEndsAt" :total="settings.turnTimeout" :paused="story.paused" :size="54" />
			</div>

			<p class="secret faint">🤫 The story so far is a secret until the end. Only the OBS widget sees it.</p>
		</section>
	</div>
</template>

<script setup>
import { computed, inject, nextTick, onMounted, ref, watch } from 'vue';
import { ROOM_KEY } from '../../lib/roomStore.js';
import { useOlderThan } from '../../lib/clock.js';
import { chimeNext, chimeTurn, swish } from '../../lib/sound.js';
import Avatar from '../shared/Avatar.vue';
import Countdown from '../shared/Countdown.vue';
import HostControls from './HostControls.vue';

const QUIPS = [
	'Plotting something devious, probably.',
	'Choosing violence (narratively).',
	'Consulting the ancient fanfic scrolls.',
	'Trying not to add a romance subplot.',
	'Definitely not just writing "and then it exploded".',
	'Weighing the pros and cons of a plot twist.',
	'Adding lore nobody asked for.',
	'Thinking very hard about a single sentence.',
];

const store = inject(ROOM_KEY);
const view = computed(() => store.state.view);
const me = computed(() => view.value.me);
const story = computed(() => view.value.story);
const web = computed(() => story.value.web);
const settings = computed(() => view.value.settings);
const maxLen = computed(() => settings.value.maxLineLength);

const activePlayers = computed(() => view.value.players.filter((p) => p.status === 'active'));
const isMyTurn = computed(() => web.value.current?.id === me.value.id);
const amNext = computed(() => !isMyTurn.value && web.value.upNext === me.value.id);
const isTyping = computed(() => !!store.state.typing[web.value.current?.id]);

const currentPlayer = computed(() => view.value.players.find((p) => p.id === web.value.current?.id));
const droppedLongEnough = useOlderThan(() => web.value.currentSince, 20000);
const writerDropped = computed(() => !isMyTurn.value && currentPlayer.value && !currentPlayer.value.connected && droppedLongEnough.value);

const progressText = computed(() => {
	const done = web.value.turnsDone;
	if (web.value.planned)
		return `Line ${Math.min(done + 1, web.value.planned)} of ~${web.value.planned}`;
	return `Line ${done + 1}`;
});

const quip = ref(QUIPS[Math.floor(Math.random() * QUIPS.length)]);
watch(() => web.value.current?.id, () => {
	quip.value = QUIPS[Math.floor(Math.random() * QUIPS.length)];
});


// ---- writing ----
const draftKey = computed(() => `fanfic.draft.${story.value.slug}.${web.value.turnsDone}`);
const text = ref('');
const sending = ref(false);
const input = ref(null);

/**
 * Restore a draft saved in this tab (refresh mid-turn) and focus the box.
 */
function restoreDraft() {
	try {
		text.value = sessionStorage.getItem(draftKey.value) || '';
	}
	catch {
		text.value = '';
	}
	nextTick(() => input.value?.focus());
}

/** Save the draft locally and send live typing. */
function onType() {
	try {
		sessionStorage.setItem(draftKey.value, text.value);
	}
	catch {
		// ignore
	}
	store.sendDraft(text.value);
}

/** Submit the line. */
async function submit() {
	if (!text.value.trim() || sending.value)
		return;
	sending.value = true;
	const res = await store.submit(text.value);
	sending.value = false;
	if (res.ok) {
		try {
			sessionStorage.removeItem(draftKey.value);
		}
		catch {
			// ignore
		}
		text.value = '';
		swish();
	}
}


// ---- sounds + focus on turn changes ----
watch(isMyTurn, (mine) => {
	if (mine) {
		chimeTurn();
		restoreDraft();
	}
});
watch(amNext, (next) => {
	if (next)
		chimeNext();
});
onMounted(() => {
	if (isMyTurn.value)
		restoreDraft();
});
</script>

<style scoped>
.story-web {
	max-width: 900px;
	margin: 0 auto;
}

.topbar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 1rem;
	flex-wrap: wrap;
	margin: 0.6rem 0 1rem;
}

.turn-count {
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 1.4rem;
}

.order-strip {
	display: flex;
	gap: 0.45rem;
	flex-wrap: wrap;
}

.strip-item {
	position: relative;
	padding: 6px;
}

.strip-item.next::after {
	content: '';
	position: absolute;
	inset: 0;
	border: 2px dashed var(--blue);
	border-radius: 50%;
}

.next-tag {
	position: absolute;
	bottom: -10px;
	left: 50%;
	transform: translateX(-50%);
	font-size: 0.65rem;
	font-weight: 800;
	background: var(--blue);
	color: #fff;
	border-radius: 999px;
	padding: 0 0.45em;
}

.host {
	margin-bottom: 1.2rem;
}

.paused-banner {
	background: var(--ink);
	color: #fff;
	text-align: center;
	font-family: var(--font-display);
	font-size: 1.2rem;
	padding: 0.5rem;
	border-radius: 12px;
	margin-bottom: 1rem;
}

.final-banner, .next-banner {
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 1.6rem;
	text-align: center;
	padding: 0.6rem 1rem;
	border: var(--border);
	border-radius: 14px;
	box-shadow: var(--shadow);
	margin-bottom: 1.4rem;
}

.final-banner {
	background: var(--accent);
	color: #fff;
}

.next-banner {
	background: var(--sticky-blue);
	animation: pop-in 0.45s cubic-bezier(0.2, 0.9, 0.3, 1.3) both, bob 1.4s 0.5s ease-in-out infinite;
}

/* ---- the note ---- */
.note-card {
	position: relative;
	background: var(--sticky);
	border: var(--border);
	border-radius: 6px 6px 26px 6px;
	box-shadow: var(--shadow);
	padding: 1.3rem 1.5rem 1.6rem;
	transform: rotate(-1deg);
	animation: unfold 0.8s cubic-bezier(0.2, 0.9, 0.3, 1.1) both;
	transform-origin: top center;
}

.note-label {
	font-weight: 800;
	font-size: 0.9rem;
	color: var(--ink-soft);
}

.note-text {
	font-family: var(--font-display);
	font-weight: 500;
	font-size: clamp(1.4rem, 3.2vw, 2rem);
	line-height: 1.3;
	margin: 0.3rem 0 0;
	overflow-wrap: anywhere;
}

.fold {
	position: absolute;
	right: -3px;
	bottom: -3px;
	width: 34px;
	height: 34px;
	background: linear-gradient(135deg, #f0dd7a 50%, transparent 50%);
	border-top: 3px solid var(--ink);
	border-left: 3px solid var(--ink);
	border-radius: 0 0 22px 0;
}

.write {
	margin-top: 2rem;
	animation: fade-up 0.4s 0.5s ease both;
}

.write-label {
	display: block;
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 1.2rem;
	margin-bottom: 0.4rem;
}

.line-input {
	font-size: 1.25rem;
	resize: vertical;
	min-height: 5.5rem;
	margin-bottom: 0.7rem;
}

.counter {
	font-weight: 800;
	font-size: 0.85rem;
	color: var(--ink-faint);
}

.counter.near {
	color: var(--accent);
}

.hint {
	font-size: 0.8rem;
}

@media (max-width: 600px) {
	.hint {
		display: none;
	}
}

/* ---- waiting ---- */
.waiting {
	text-align: center;
}

.writer-card {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 0.6rem;
	padding: 2.2rem 1.5rem 1.8rem;
	max-width: 560px;
	margin: 1rem auto 0;
}

.writing-title {
	font-size: 1.8rem;
	margin: 0.6rem 0 0;
}

.dots i {
	font-style: normal;
	opacity: 0.25;
}

.dots.active i {
	animation: dot 1s infinite;
}

.dots.active i:nth-child(2) { animation-delay: 0.15s; }
.dots.active i:nth-child(3) { animation-delay: 0.3s; }

@keyframes dot {
	0%, 100% { opacity: 0.25; transform: translateY(0); }
	40% { opacity: 1; transform: translateY(-5px); }
}

.dots i {
	display: inline-block;
}

.quip {
	font-style: italic;
	margin: 0;
}

.dropped {
	background: #ffe1dc;
	border: 2px solid var(--ink);
	border-radius: 10px;
	padding: 0.4rem 0.8rem;
	font-weight: 700;
	margin: 0.4rem 0 0;
}

.secret {
	margin-top: 2rem;
	font-size: 0.9rem;
}
</style>
