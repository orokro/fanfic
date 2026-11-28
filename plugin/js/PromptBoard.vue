<!--
	PromptBoard.vue
	---------------

	Plugin "Prompt Board" widget: in the lobby, a sticky-note wall of the
	prompts chat suggests with !prompt (newest first). During a story it
	shrinks to a single note with the prompt being played.
-->
<template>
	<div class="board" :class="`theme-${theme}`" :style="{ '--scale': scale }">
		<div v-if="statusMsg" class="pill">{{ statusMsg }}</div>

		<template v-else-if="ct.view">
			<div v-if="ct.view.phase === 'lobby'" class="wall">
				<div class="title">💡 Suggest a story! <b>!{{ ct.words.prompt }} your idea</b></div>
				<TransitionGroup name="pop" tag="div" class="notes">
					<div
						v-for="(p, i) in prompts"
						:key="p.id"
						class="note"
						:style="{ '--tilt': `${TILTS[i % TILTS.length]}deg`, '--bg': BGS[i % BGS.length] }"
					>
						<span class="text">{{ p.text }}</span>
						<span class="by">{{ p.source === 'chat' ? '💬' : '✏️' }} {{ p.author }}</span>
					</div>
				</TransitionGroup>
				<p v-if="!prompts.length" class="empty">No prompts yet. Be the first!</p>
			</div>

			<div v-else-if="ct.view.story" class="playing">
				<div class="note big" style="--tilt: -1.5deg; --bg: var(--sticky)">
					<span class="label">Now writing</span>
					<span class="text">{{ ct.view.story.prompt.text }}</span>
					<span v-if="ct.view.story.prompt.author" class="by">suggested by {{ ct.view.story.prompt.author }}</span>
				</div>
			</div>
		</template>
	</div>
</template>

<script setup>
import { computed } from 'vue';
import { useCT, statusText } from './useCT.js';

const TILTS = [-2, 1.5, -1, 2.2, -1.6, 0.8];
const BGS = ['var(--sticky-pink)', 'var(--sticky)', 'var(--sticky-blue)', 'var(--sticky-green)'];

const ct = useCT();
const statusMsg = computed(() => statusText(ct.status));
const theme = computed(() => ct.settings.widgetTheme || 'notebook');
const scale = computed(() => Math.min(2, Math.max(0.5, Number(ct.settings.widgetScale) || 1)));
const prompts = computed(() => (ct.view?.prompts || []).slice().reverse().slice(0, 9));
</script>

<style scoped>
.board {
	position: fixed;
	inset: 0;
	padding: calc(10px * var(--scale));
	font-size: calc(17px * var(--scale));
	color: var(--ink);
	font-family: var(--font-body);
	overflow: hidden;
}

.pill {
	display: inline-block;
	background: rgba(43, 45, 66, 0.85);
	color: #fff;
	font-weight: 800;
	padding: 0.35em 1em;
	border-radius: 999px;
	font-size: 0.85em;
}

.title {
	display: inline-block;
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 1.15em;
	background: var(--paper);
	border: 3px solid var(--ink);
	border-radius: 999px;
	padding: 0.25em 0.9em;
	box-shadow: 3px 3px 0 var(--ink);
	margin-bottom: 0.8em;
}

.title b {
	background: var(--ink);
	color: #fff;
	border-radius: 8px;
	padding: 0 0.4em;
	margin-left: 0.3em;
}

.notes {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(calc(150px * var(--scale)), 1fr));
	gap: 0.7em;
}

.note {
	display: flex;
	flex-direction: column;
	background: var(--bg);
	border: 2.5px solid var(--ink);
	border-radius: 4px 4px 14px 4px;
	box-shadow: 3px 3px 0 var(--ink);
	padding: 0.5em 0.65em;
	transform: rotate(var(--tilt));
	line-height: 1.3;
}

.text {
	font-family: var(--font-display);
	font-weight: 500;
	overflow-wrap: anywhere;
}

.by {
	font-size: 0.72em;
	font-weight: 800;
	color: var(--ink-soft);
	margin-top: 0.3em;
}

.label {
	font-size: 0.75em;
	font-weight: 800;
	text-transform: uppercase;
	letter-spacing: 0.1em;
	color: var(--accent);
}

.big {
	max-width: 30em;
}

.big .text {
	font-size: 1.35em;
}

.empty {
	display: inline-block;
	background: var(--paper);
	border-radius: 10px;
	padding: 0.3em 0.7em;
	font-style: italic;
	color: var(--ink-soft);
}

.pop-enter-active {
	animation: pop-in 0.45s cubic-bezier(0.2, 0.9, 0.3, 1.3) both;
}

.theme-neon {
	--ink: #f2f4ff;
	--ink-soft: #b9bde0;
	--paper: #1a1838;
	--sticky: #2a2350;
	--sticky-pink: #3a1f4d;
	--sticky-blue: #1d2f52;
	--sticky-green: #1c3c3a;
}

.theme-parchment {
	--ink: #3b2a1a;
	--paper: #f4e4c1;
	--sticky: #f8e7b0;
	--sticky-pink: #f0d0b8;
	--sticky-blue: #e2d9bf;
	--sticky-green: #dfe3bb;
}
</style>
