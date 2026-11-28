<!--
	Confetti.vue
	------------

	A one-shot burst of paper confetti (plain DOM + CSS, no canvas). Mount it
	(or bump `fire`) to throw another handful.
-->
<template>
	<div class="confetti" aria-hidden="true">
		<span
			v-for="p in pieces"
			:key="p.id"
			class="piece"
			:style="p.style"
		/>
	</div>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue';

const COLORS = ['#ff5d73', '#3fa7ff', '#ffb627', '#3ecf8e', '#a66cff', '#ff8c42'];

const props = defineProps({
	/** Change this number to throw another burst. */
	fire: { type: Number, default: 0 },
	count: { type: Number, default: 90 },
});

const pieces = ref([]);
let nextId = 0;

/**
 * Throw a burst.
 */
function burst() {
	const batch = Array.from({ length: props.count }, () => {
		const id = nextId++;
		const left = Math.random() * 100;
		const drift = (Math.random() - 0.5) * 240;
		const dur = 2.2 + Math.random() * 1.8;
		const delay = Math.random() * 0.4;
		const w = 6 + Math.random() * 8;
		return {
			id,
			style: {
				left: `${left}%`,
				width: `${w}px`,
				height: `${w * (0.4 + Math.random() * 0.6)}px`,
				background: COLORS[id % COLORS.length],
				animationDuration: `${dur}s`,
				animationDelay: `${delay}s`,
				'--drift': `${drift}px`,
				'--spin': `${(Math.random() > 0.5 ? 1 : -1) * (360 + Math.random() * 720)}deg`,
			},
		};
	});
	pieces.value.push(...batch);
	setTimeout(() => {
		const ids = new Set(batch.map((b) => b.id));
		pieces.value = pieces.value.filter((p) => !ids.has(p.id));
	}, 4800);
}

onMounted(burst);
watch(() => props.fire, burst);
</script>

<style scoped>
.confetti {
	position: fixed;
	inset: 0;
	pointer-events: none;
	overflow: hidden;
	z-index: 50;
}

.piece {
	position: absolute;
	top: -20px;
	border: 1px solid rgba(0, 0, 0, 0.25);
	animation-name: fall;
	animation-timing-function: cubic-bezier(0.25, 0.4, 0.45, 1);
	animation-fill-mode: forwards;
}

@keyframes fall {
	0% { transform: translate(0, 0) rotate(0); opacity: 1; }
	85% { opacity: 1; }
	100% { transform: translate(var(--drift), 105vh) rotate(var(--spin)); opacity: 0; }
}
</style>
