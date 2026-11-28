<!--
	Avatar.vue
	----------

	A player's emoji in a marker-coloured circle. Optional states: dimmed
	(disconnected), wobbling (writing right now), a little host crown.
-->
<template>
	<span
		class="avatar"
		:class="{ dim, wobble, ring }"
		:style="{ '--c': player?.color || '#999', '--s': `${size}px` }"
		:title="player?.name"
	>
		<span class="face">{{ player?.emoji || '✏️' }}</span>
		<span v-if="crown" class="crown" aria-label="host">👑</span>
	</span>
</template>

<script setup>
/**
 * @typedef {Object} AvatarPlayer
 * @property {string} name
 * @property {string} emoji
 * @property {string} color
 */

defineProps({
	/** @type {AvatarPlayer} */
	player: { type: Object, default: null },
	/** Diameter in px. */
	size: { type: Number, default: 40 },
	/** Faded (offline). */
	dim: { type: Boolean, default: false },
	/** Pencil-wiggle animation (writing now). */
	wobble: { type: Boolean, default: false },
	/** Thick coloured ring (highlight). */
	ring: { type: Boolean, default: false },
	/** Show the host crown. */
	crown: { type: Boolean, default: false },
});
</script>

<style scoped>
.avatar {
	position: relative;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex: none;
	width: var(--s);
	height: var(--s);
	border-radius: 50%;
	background: var(--c);
	border: 2px solid var(--ink, #2b2d42);
	box-shadow: 2px 2px 0 var(--ink, #2b2d42);
	transition: opacity 0.2s, transform 0.2s;
}

.face {
	font-size: calc(var(--s) * 0.56);
	line-height: 1;
	filter: drop-shadow(0 1px 0 rgba(0, 0, 0, 0.15));
}

.dim {
	opacity: 0.4;
	filter: grayscale(0.6);
}

.wobble {
	animation: wobble 0.6s ease-in-out infinite;
}

.ring {
	box-shadow: 0 0 0 4px #fff, 0 0 0 7px var(--c);
}

.crown {
	position: absolute;
	top: calc(var(--s) * -0.42);
	left: 50%;
	transform: translateX(-50%) rotate(-12deg);
	font-size: calc(var(--s) * 0.42);
}
</style>
