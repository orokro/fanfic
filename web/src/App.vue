<!--
	App.vue
	-------

	Site shell: a slim header with the logo and a sound toggle, then the
	routed page.
-->
<template>
	<header class="site-header">
		<RouterLink to="/" class="logo">
			<span class="logo-mark">✎</span>
			<span class="logo-text">{{ BRAND.name }}</span>
		</RouterLink>
		<div class="spacer" />
		<button class="btn ghost small" :title="soundOn ? 'Mute sounds' : 'Turn sounds on'" @click="toggleSound">
			{{ soundOn ? '🔊' : '🔇' }}
		</button>
	</header>
	<main>
		<RouterView />
	</main>
</template>

<script setup>
import { BRAND } from './lib/brand.js';
import { soundOn, toggleSound } from './lib/sound.js';
</script>

<style scoped>
.site-header {
	display: flex;
	align-items: center;
	gap: 0.8rem;
	padding: 0.7rem 1.2rem 0.7rem 96px;
	max-width: 1280px;
	margin: 0 auto;
}

@media (max-width: 700px) {
	.site-header {
		padding-left: 34px;
	}
}

.logo {
	display: inline-flex;
	align-items: center;
	gap: 0.5rem;
	color: var(--ink);
	text-decoration: none;
}

.logo-mark {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 2.2rem;
	height: 2.2rem;
	border-radius: 10px;
	background: var(--yellow);
	border: var(--border);
	box-shadow: var(--shadow-sm);
	font-size: 1.3rem;
	transform: rotate(-8deg);
}

.logo-text {
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 1.35rem;
}

.spacer {
	flex: 1;
}

main {
	max-width: 1280px;
	margin: 0 auto;
	padding: 0.5rem 1.2rem 4rem 96px;
}

@media (max-width: 700px) {
	main {
		padding-left: 34px;
		padding-right: 0.8rem;
	}
}
</style>
