<!--
	Room.vue
	--------

	/r/:code. One page for the whole game: it joins (by saved token, the
	password handed over from the landing page, or the join form), then
	shows the lobby, the story, or the reveal depending on the room's phase.
	Phase changes are just new views from the server, no navigation.
-->
<template>
	<div class="room-page">
		<div v-if="!state.connected && state.status === 'joined'" class="offline-pill">Reconnecting…</div>

		<template v-if="state.status === 'joined' && view">
			<LobbyView v-if="view.phase === 'lobby'" :just-created="justCreated" />
			<template v-else-if="view.phase === 'story'">
				<StoryWeb v-if="view.story?.mode === 'web'" />
				<StoryCT v-else />
			</template>
			<RevealView v-else-if="view.phase === 'reveal'" />
		</template>

		<JoinForm
			v-else-if="state.status === 'needsJoin'"
			:code="code"
			:initial-password="initialPassword"
			:initial-name="initialName"
			:error="state.error"
		/>

		<div v-else-if="state.status === 'kicked' || state.status === 'gone'" class="card tape notice">
			<h2>{{ state.status === 'kicked' ? '🥾 You\'re out' : '🕳️ No room here' }}</h2>
			<p>{{ state.error || 'That room doesn\'t exist (any more).' }}</p>
			<RouterLink to="/" class="btn primary">Back to the start</RouterLink>
		</div>

		<div v-else class="loading">
			<span class="pencil">✏️</span> Finding room {{ code }}…
		</div>

		<TransitionGroup name="toast" tag="div" class="toasts">
			<div v-for="t in state.toasts" :key="t.id" class="toast" :class="t.kind">{{ t.text }}</div>
		</TransitionGroup>
	</div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, provide } from 'vue';
import { createRoomStore, ROOM_KEY } from '../lib/roomStore.js';
import { getToken } from '../lib/storage.js';
import JoinForm from '../components/room/JoinForm.vue';
import LobbyView from '../components/room/LobbyView.vue';
import StoryWeb from '../components/room/StoryWeb.vue';
import StoryCT from '../components/room/StoryCT.vue';
import RevealView from '../components/room/RevealView.vue';

const props = defineProps({
	code: { type: String, required: true },
});

const code = props.code.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
const store = createRoomStore(code);
provide(ROOM_KEY, store);

const state = store.state;
const view = computed(() => state.view);

// handed over from the landing page (history state) or an invite link (#pw=)
const handoff = window.history.state || {};
const hashPw = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('pw') || '';
const initialPassword = handoff.password || hashPw;
const initialName = handoff.name || '';
const justCreated = !!handoff.justCreated;

onMounted(async () => {
	// keep the password out of the address bar once we've read it
	if (hashPw)
		window.history.replaceState(window.history.state, '', window.location.pathname);

	// a saved seat always wins (a refresh keeps history.state, and joining
	// with the password again would make a second player)
	if (!getToken(code) && handoff.password && handoff.name) {
		window.history.replaceState({ ...window.history.state, password: null }, '');
		await store.joinWithPassword({ name: handoff.name, password: handoff.password });
		return;
	}
	store.start();
});

onUnmounted(() => store.dispose());
</script>

<style scoped>
.room-page {
	position: relative;
}

.loading {
	font-family: var(--font-display);
	font-size: 1.4rem;
	padding: 4rem 0;
	text-align: center;
}

.pencil {
	display: inline-block;
	animation: wobble 0.6s ease-in-out infinite;
}

.notice {
	max-width: 480px;
	margin: 3rem auto;
	text-align: center;
}

.offline-pill {
	position: fixed;
	top: 12px;
	left: 50%;
	transform: translateX(-50%);
	z-index: 60;
	background: var(--ink);
	color: #fff;
	font-weight: 800;
	padding: 0.35em 1em;
	border-radius: 999px;
	animation: bob 1s ease-in-out infinite;
}

.toasts {
	position: fixed;
	right: 16px;
	bottom: 16px;
	display: flex;
	flex-direction: column;
	gap: 8px;
	z-index: 70;
	max-width: min(380px, calc(100vw - 32px));
}

.toast {
	background: #fff;
	border: var(--border);
	border-radius: 12px;
	box-shadow: var(--shadow-sm);
	padding: 0.6em 0.9em;
	font-weight: 700;
}

.toast.error { background: #ffe1dc; }
.toast.good { background: #dcf8e8; }

.toast-enter-active, .toast-leave-active { transition: all 0.3s ease; }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateX(30px); }
</style>
