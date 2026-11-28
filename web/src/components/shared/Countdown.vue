<!--
	Countdown.vue
	-------------

	A pencil-ring countdown: the ring "erases" as time runs out and turns
	red for the last 5 seconds. Reads server-synced time from lib/clock.js.
-->
<template>
	<div class="countdown" :class="{ urgent, paused }" :style="{ '--size': `${size}px` }">
		<svg viewBox="0 0 100 100" aria-hidden="true">
			<circle class="track" cx="50" cy="50" r="42" />
			<circle
				class="bar"
				cx="50" cy="50" r="42"
				:stroke-dasharray="CIRC"
				:stroke-dashoffset="CIRC * (1 - fraction)"
			/>
		</svg>
		<span class="num">{{ paused ? '❚❚' : (seconds ?? '–') }}</span>
	</div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useCountdown } from '../../lib/clock.js';

const CIRC = 2 * Math.PI * 42;

const props = defineProps({
	/** Server epoch ms when time runs out (null = no timer). */
	endsAt: { type: Number, default: null },
	/** Full length of this phase in seconds (for the ring fraction). */
	total: { type: Number, default: 30 },
	/** Show the paused state. */
	paused: { type: Boolean, default: false },
	/** Diameter in px. */
	size: { type: Number, default: 64 },
});

const { ms, seconds } = useCountdown(() => props.endsAt);

// the phase length can grow (host pressed Extend), so track the biggest seen
const span = ref(props.total * 1000);
watch(() => props.endsAt, () => (span.value = Math.max(props.total * 1000, ms.value || 0)));

const fraction = computed(() => {
	if (ms.value == null)
		return 1;
	return Math.max(0, Math.min(1, ms.value / Math.max(span.value, ms.value)));
});

const urgent = computed(() => seconds.value != null && seconds.value <= 5 && !props.paused);
</script>

<style scoped>
.countdown {
	position: relative;
	width: var(--size);
	height: var(--size);
	flex: none;
}

svg {
	width: 100%;
	height: 100%;
	transform: rotate(-90deg);
}

circle {
	fill: none;
	stroke-width: 9;
}

.track {
	stroke: rgba(0, 0, 0, 0.1);
}

.bar {
	stroke: var(--blue, #3fa7ff);
	stroke-linecap: round;
	transition: stroke-dashoffset 0.25s linear, stroke 0.2s;
}

.urgent .bar {
	stroke: var(--accent, #ff5d73);
}

.urgent .num {
	color: var(--accent, #ff5d73);
	animation: bob 0.5s ease-in-out infinite;
}

.num {
	position: absolute;
	inset: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	font-family: var(--font-display);
	font-weight: 700;
	font-size: calc(var(--size) * 0.36);
}

.paused .num {
	font-size: calc(var(--size) * 0.26);
}
</style>
