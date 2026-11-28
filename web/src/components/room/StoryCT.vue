<!--
	StoryCT.vue
	-----------

	Chat Toys mode. Each turn: Write (everyone, or this turn's pair, writes
	a candidate from the last chosen line) -> Vote (chat picks with
	!sentence A..H) -> Reveal (winner locked in, author revealed, points).
-->
<template>
	<div class="story-ct">
		<div class="topbar">
			<div>
				<span class="turn-count">Turn {{ ct.turn }}<template v-if="ct.totalTurns"> of {{ ct.totalTurns }}</template></span>
				<span class="phase-badge" :class="ct.phase">{{ PHASE_LABEL[ct.phase] }}</span>
			</div>
			<Countdown :ends-at="ct.endsAt" :total="phaseTotal" :paused="story.paused" :size="58" />
		</div>

		<HostControls v-if="me.isHost" class="host" />

		<div v-if="story.paused" class="paused-banner">⏸ The host paused the game</div>
		<div v-if="ct.isFinal && ct.phase === 'write'" class="final-banner pop-in">🏁 Last line: bring it home!</div>

		<PromptBanner v-if="story.prompt && !ct.lastLine.isPrompt" :prompt="story.prompt" />

		<div class="note-card" :key="`note-${ct.turn}`">
			<span class="note-label">{{ ct.lastLine.isPrompt ? '📜 The story begins with this prompt…' : '📨 The last line chat picked…' }}</span>
			<p class="note-text">{{ ct.lastLine.text }}</p>
		</div>

		<!-- ======== WRITE ======== -->
		<section v-if="ct.phase === 'write'" class="phase">
			<form v-if="ct.amWriter" class="write" @submit.prevent="submit">
				<label class="write-label" for="ct-input">
					{{ ct.myText ? '✅ Sent! You can still change it until time\'s up:' : 'Write your candidate for the next line:' }}
				</label>
				<textarea
					id="ct-input"
					v-model="text"
					class="input line-input"
					:maxlength="settings.maxLineLength"
					rows="3"
					placeholder="And then…"
					@keydown.enter.exact.prevent="submit"
				/>
				<div class="row">
					<span class="counter">{{ text.length }} / {{ settings.maxLineLength }}</span>
					<span class="grow" />
					<button class="btn primary big" :disabled="!text.trim() || text.trim() === ct.myText || sending || story.paused">
						{{ ct.myText ? 'Update my line' : 'Send it in 🗳️' }}
					</button>
				</div>
			</form>
			<div v-else class="sitting-out card">
				<p class="big-text">
					<template v-if="ct.writers.length === 2">
						<b :style="{ color: ct.writers[0].color }">{{ ct.writers[0].name }}</b> and
						<b :style="{ color: ct.writers[1].color }">{{ ct.writers[1].name }}</b> are going head-to-head this turn.
					</template>
					<template v-else>You're sitting this turn out.</template>
				</p>
				<p class="faint">Your turn to write comes around soon.</p>
			</div>

			<div class="writers">
				<span v-for="w in ct.writers" :key="w.id" class="writer-chip" :class="{ done: ct.submitted.includes(w.id) }">
					<Avatar :player="w" :size="26" />
					{{ w.name }} {{ ct.submitted.includes(w.id) ? '✅' : '✍️' }}
				</span>
			</div>
		</section>

		<!-- ======== VOTE ======== -->
		<section v-else-if="ct.phase === 'vote'" class="phase">
			<h2 class="vote-title">🗳️ Chat is voting! <span class="faint">Type <code>!sentence {{ labelsHint }}</code></span></h2>
			<VoteBoard :candidates="ct.candidates" :tally="ct.tally" phase="vote" />
			<p class="faint center voters">{{ ct.tally?.voters || 0 }} {{ ct.tally?.voters === 1 ? 'vote' : 'votes' }} so far from {{ view.chats.length }} {{ view.chats.length === 1 ? 'chat' : 'chats' }}</p>
		</section>

		<!-- ======== REVEAL ======== -->
		<section v-else class="phase">
			<h2 class="reveal-title pop-in">{{ revealHeadline }}</h2>
			<VoteBoard v-if="ct.candidates.length" :candidates="ct.candidates" :tally="ct.tally" :winner="ct.winner" phase="reveal" />
		</section>

		<Scoreboard v-if="story.scores?.length" class="mini-scores card" :scores="story.scores" :show-awards="false" title="Scores so far" compact />
	</div>
</template>

<script setup>
import { computed, inject, ref, watch } from 'vue';
import { ROOM_KEY } from '../../lib/roomStore.js';
import { chimeTurn, fanfare } from '../../lib/sound.js';
import Avatar from '../shared/Avatar.vue';
import Countdown from '../shared/Countdown.vue';
import VoteBoard from '../shared/VoteBoard.vue';
import Scoreboard from '../shared/Scoreboard.vue';
import HostControls from './HostControls.vue';
import PromptBanner from './PromptBanner.vue';

const PHASE_LABEL = { write: '✍️ Writing', vote: '🗳️ Chat votes', reveal: '🎉 Reveal' };

const store = inject(ROOM_KEY);
const view = computed(() => store.state.view);
const me = computed(() => view.value.me);
const story = computed(() => view.value.story);
const ct = computed(() => story.value.ct);
const settings = computed(() => view.value.settings);

const phaseTotal = computed(() => ({
	write: settings.value.writeSeconds,
	vote: settings.value.voteSeconds,
	reveal: settings.value.revealSeconds,
}[ct.value.phase] || 30));

const labelsHint = computed(() => {
	const labels = ct.value.candidates.map((c) => c.label);
	return labels.length > 1 ? `${labels[0]}–${labels[labels.length - 1]}` : (labels[0] || 'A');
});

const revealHeadline = computed(() => {
	const w = ct.value.winner;
	if (!w || w.nobodyWrote)
		return '🦗 Nobody wrote anything this turn…';
	const author = ct.value.candidates.find((c) => c.label === w.label)?.author;
	const by = author ? ` by ${author.name}` : '';
	if (w.only)
		return `✍️ Only one line came in${by}. It goes in!`;
	if (w.noVotes)
		return `😴 Chat was asleep, so ${w.label}${by} wins by default!`;
	if (w.tie)
		return `🎲 A tie! The dice picked ${w.label}${by}!`;
	return `🏆 Chat picked ${w.label}${by}!`;
});


// ---- writing ----
const text = ref(ct.value.myText || '');
const sending = ref(false);

/** Send or update this turn's candidate. */
async function submit() {
	if (!text.value.trim() || sending.value)
		return;
	sending.value = true;
	await store.submit(text.value);
	sending.value = false;
}

// fresh box every turn; sounds on phase changes
watch(() => ct.value.turn, () => {
	text.value = '';
	if (ct.value.amWriter)
		chimeTurn();
});
watch(() => ct.value.phase, (phase) => {
	if (phase === 'reveal')
		fanfare();
});
</script>

<style scoped>
.story-ct {
	max-width: 980px;
	margin: 0 auto;
}

.topbar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 1rem;
	margin: 0.6rem 0 1rem;
}

.turn-count {
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 1.5rem;
	margin-right: 0.6rem;
}

.phase-badge {
	font-weight: 800;
	border: 2px solid var(--ink);
	border-radius: 999px;
	padding: 0.15em 0.75em;
	background: #fff;
}

.phase-badge.write { background: var(--sticky-blue); }
.phase-badge.vote { background: var(--sticky-pink); }
.phase-badge.reveal { background: var(--sticky); }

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

.final-banner {
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 1.5rem;
	text-align: center;
	padding: 0.5rem 1rem;
	border: var(--border);
	border-radius: 14px;
	box-shadow: var(--shadow);
	margin-bottom: 1.2rem;
	background: var(--accent);
	color: #fff;
}

.note-card {
	background: var(--sticky);
	border: var(--border);
	border-radius: 14px;
	box-shadow: var(--shadow);
	padding: 1rem 1.3rem 1.2rem;
	transform: rotate(-0.8deg);
	animation: unfold 0.7s cubic-bezier(0.2, 0.9, 0.3, 1.1) both;
}

.note-label {
	font-weight: 800;
	font-size: 0.88rem;
	color: var(--ink-soft);
}

.note-text {
	font-family: var(--font-display);
	font-weight: 500;
	font-size: clamp(1.25rem, 2.8vw, 1.75rem);
	line-height: 1.3;
	margin: 0.25rem 0 0;
	overflow-wrap: anywhere;
}

.phase {
	margin-top: 1.8rem;
}

.write-label {
	display: block;
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 1.15rem;
	margin-bottom: 0.4rem;
}

.line-input {
	font-size: 1.2rem;
	resize: vertical;
	min-height: 5rem;
	margin-bottom: 0.6rem;
}

.counter {
	font-weight: 800;
	font-size: 0.85rem;
	color: var(--ink-faint);
}

.sitting-out {
	text-align: center;
}

.big-text {
	font-size: 1.3rem;
	font-family: var(--font-display);
}

.writers {
	display: flex;
	flex-wrap: wrap;
	gap: 0.5rem;
	margin-top: 1.2rem;
}

.writer-chip {
	display: inline-flex;
	align-items: center;
	gap: 0.4rem;
	background: #fff;
	border: 2px solid var(--ink);
	border-radius: 999px;
	padding: 0.15rem 0.7rem 0.15rem 0.2rem;
	font-weight: 800;
	font-size: 0.9rem;
	opacity: 0.6;
}

.writer-chip.done {
	opacity: 1;
	background: var(--sticky-green);
}

.vote-title, .reveal-title {
	font-size: 1.6rem;
	margin-bottom: 1.2rem;
}

.vote-title .faint {
	font-size: 1rem;
	font-family: var(--font-body);
}

.voters {
	margin-top: 1rem;
}

.mini-scores {
	margin-top: 2rem;
	max-width: 520px;
}
</style>
