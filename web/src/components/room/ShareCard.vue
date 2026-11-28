<!--
	ShareCard.vue
	-------------

	Room code + password with copy buttons, and an invite link that fills
	the password in. Warns not to show it on stream.
-->
<template>
	<div class="card share" :class="{ highlight }">
		<h3>{{ highlight ? '🎉 Room made! Share these' : '🔑 Invite writers' }}</h3>
		<div class="pair">
			<div class="item">
				<span class="label">Room code</span>
				<button class="value code" title="Copy" @click="copy(view.code, 'Code')">{{ view.code }}</button>
			</div>
			<div class="item">
				<span class="label">Password</span>
				<button class="value pw" title="Copy" @click="copy(view.password, 'Password')">{{ view.password }}</button>
			</div>
		</div>
		<button class="btn small blue invite" @click="copy(inviteLink, 'Invite link')">📋 Copy invite link</button>
		<p class="warn">🙈 The link includes the password. Send it privately and keep it off stream.</p>
	</div>
</template>

<script setup>
import { computed, inject } from 'vue';
import { ROOM_KEY } from '../../lib/roomStore.js';
import { copyText } from '../../lib/copy.js';

defineProps({
	highlight: { type: Boolean, default: false },
});

const store = inject(ROOM_KEY);
const view = computed(() => store.state.view);
const inviteLink = computed(() => `${window.location.origin}/r/${view.value.code}#pw=${encodeURIComponent(view.value.password)}`);

/**
 * Copy and toast.
 *
 * @param {string} text
 * @param {string} what
 */
async function copy(text, what) {
	const ok = await copyText(text);
	store.toast(ok ? `${what} copied!` : 'Couldn\'t copy. Select it by hand?', ok ? 'good' : 'error');
}
</script>

<style scoped>
.share.highlight {
	background: var(--sticky);
	animation: pop-in 0.5s cubic-bezier(0.2, 0.9, 0.3, 1.3) both;
}

.pair {
	display: grid;
	grid-template-columns: 1fr 1.4fr;
	gap: 0.7rem;
	margin-bottom: 0.8rem;
}

.item {
	display: flex;
	flex-direction: column;
	min-width: 0;
}

.label {
	font-size: 0.75rem;
	font-weight: 800;
	text-transform: uppercase;
	letter-spacing: 0.08em;
	color: var(--ink-soft);
}

.value {
	font-family: var(--font-display);
	font-weight: 700;
	background: #fff;
	border: 2px dashed var(--ink);
	border-radius: 10px;
	padding: 0.3rem 0.5rem;
	cursor: pointer;
	text-align: left;
	color: var(--ink);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.value:hover {
	background: var(--sticky-blue);
}

.code {
	font-size: 1.5rem;
	letter-spacing: 0.15em;
}

.pw {
	font-size: 1.05rem;
	line-height: 2.1;
}

.invite {
	width: 100%;
}

.warn {
	font-size: 0.8rem;
	color: var(--ink-soft);
	margin: 0.6rem 0 0;
}
</style>
