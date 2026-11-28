<!--
	HostControls.vue
	----------------

	The host's story controls. Web mode: skip the writer, final turn next,
	pause, end. Chat Toys mode: close the current phase, +15s, final turn
	next, pause, end.
-->
<template>
	<div class="host-controls">
		<span class="label">Host</span>
		<button v-if="mode === 'web'" class="btn small" :class="{ yellow: nudgeSkip }" @click="store.skip()">⏭ Skip {{ currentName }}</button>
		<button v-else class="btn small" @click="store.skip()">⏭ {{ ctSkipLabel }}</button>
		<button v-if="mode === 'chattoys' || story.web?.turnEndsAt" class="btn small" :disabled="story.paused" @click="store.extend()">⏱ +15s</button>
		<button class="btn small" :disabled="finalLocked" @click="store.finalNext()">🏁 {{ finalLocked ? 'Final turn set' : 'Final turn next' }}</button>
		<button class="btn small" @click="store.pause(!story.paused)">{{ story.paused ? '▶ Resume' : '⏸ Pause' }}</button>
		<button class="btn small danger" @click="end">⏹ End story</button>
	</div>
</template>

<script setup>
import { computed, inject } from 'vue';
import { ROOM_KEY } from '../../lib/roomStore.js';

defineProps({
	/** Highlight the skip button (writer dropped). */
	nudgeSkip: { type: Boolean, default: false },
});

const store = inject(ROOM_KEY);
const story = computed(() => store.state.view.story);
const mode = computed(() => story.value.mode);
const currentName = computed(() => story.value.web?.current?.name || 'writer');

const finalLocked = computed(() => {
	if (mode.value === 'web')
		return story.value.web.finalNext || story.value.web.currentIsFinal;
	return story.value.ct.finalNext || story.value.ct.isFinal;
});

const ctSkipLabel = computed(() => ({
	write: 'Close writing',
	vote: 'Close the vote',
	reveal: 'Next turn',
}[story.value.ct?.phase] || 'Skip'));

/** End the story after confirming. */
function end() {
	const lines = story.value.lineCount;
	const msg = lines
		? `End the story now? It has ${lines} ${lines === 1 ? 'line' : 'lines'} and goes straight to the reveal.`
		: 'End now? Nothing has been written yet, so this just goes back to the lobby.';
	if (window.confirm(msg))
		store.endStory();
}

</script>

<style scoped>
.host-controls {
	display: flex;
	flex-wrap: wrap;
	gap: 0.4rem;
	align-items: center;
	background: var(--ink);
	padding: 0.45rem 0.6rem;
	border-radius: 14px;
}

.label {
	color: #fff;
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 0.85rem;
	text-transform: uppercase;
	letter-spacing: 0.1em;
	padding: 0 0.3rem;
}

.host-controls .btn {
	box-shadow: none;
	border-color: #fff;
}
</style>
