<!--
	PromptBanner.vue
	----------------

	The story's prompt, pinned at the top of the story screen for every
	player the whole time, as a reminder of what you're all writing about.
-->
<template>
	<div class="prompt-banner">
		<span class="pin" aria-hidden="true">📌</span>
		<span class="label">The prompt</span>
		<span class="text">{{ prompt.text }}</span>
		<span v-if="prompt.author" class="by faint">· {{ prompt.source === 'chat' ? '💬 ' : '' }}{{ prompt.author }}</span>
	</div>
</template>

<script setup>
defineProps({
	/** { text, author?, source? } */
	prompt: { type: Object, required: true },
});
</script>

<style scoped>
.prompt-banner {
	display: flex;
	align-items: baseline;
	flex-wrap: wrap;
	gap: 0.2rem 0.6rem;
	background: #fff;
	border: 2.5px solid var(--ink);
	border-radius: 12px;
	box-shadow: var(--shadow-sm);
	padding: 0.55rem 1rem 0.55rem 2.2rem;
	margin-bottom: 1.4rem;
	position: relative;
}

.pin {
	position: absolute;
	left: 0.55rem;
	top: 0.45rem;
	font-size: 1.1rem;
	transform: rotate(-20deg);
}

.label {
	font-weight: 800;
	font-size: 0.75rem;
	text-transform: uppercase;
	letter-spacing: 0.1em;
	color: var(--accent);
}

.text {
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 1.15rem;
	line-height: 1.25;
	overflow-wrap: anywhere;
}

.by {
	font-size: 0.85rem;
	font-weight: 700;
}
</style>
