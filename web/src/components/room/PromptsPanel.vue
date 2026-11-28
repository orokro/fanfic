<!--
	PromptsPanel.vue
	----------------

	The prompt wall: anyone in the room adds prompts; chat adds them too
	with !prompt when a Chat-Toys plugin is linked. The host starts a story
	from any prompt, or rolls a random one.
-->
<template>
	<div class="card prompts tape">
		<div class="row head">
			<h2 class="grow">💡 Prompts</h2>
			<button v-if="isHost" class="btn yellow" :disabled="!unusedCount && !prompts.length" @click="startRandom">🎲 Random prompt</button>
		</div>

		<form class="add row" @submit.prevent="add">
			<input
				v-model="draft"
				class="input grow"
				:maxlength="PROMPT_MAX"
				placeholder="A wizard accidentally opens a food truck…"
			>
			<button class="btn green" :disabled="draft.trim().length < 3">Add</button>
		</form>
		<p v-if="view.chats.length" class="faint chat-hint">💬 Chat can add prompts with <code>!prompt your idea</code></p>

		<TransitionGroup v-if="prompts.length" name="note" tag="ul" class="wall">
			<li
				v-for="(p, i) in sorted"
				:key="p.id"
				class="note"
				:class="{ used: p.used, chat: p.source === 'chat' }"
				:style="{ '--tilt': `${TILTS[i % TILTS.length]}deg` }"
			>
				<p class="text">{{ p.text }}</p>
				<div class="meta">
					<span class="by">
						<template v-if="p.source === 'chat'">💬 {{ p.author }} <span class="faint">in {{ p.channel }}'s chat</span></template>
						<template v-else>✏️ {{ p.author }}</template>
					</span>
					<span v-if="p.used" class="chip used-chip">used</span>
				</div>
				<div class="actions">
					<button v-if="isHost" class="btn small primary" @click="startWith(p)">▶ Start</button>
					<button v-if="isHost || p.playerId === view.me.id" class="btn small ghost" title="Delete" @click="store.removePrompt(p.id)">✕</button>
				</div>
			</li>
		</TransitionGroup>
		<p v-else class="empty faint">No prompts yet. Add the first one!</p>
	</div>
</template>

<script setup>
import { computed, inject, ref } from 'vue';
import { ROOM_KEY } from '../../lib/roomStore.js';

const PROMPT_MAX = 200;
const TILTS = [-1.6, 1.2, -0.8, 1.8, -1.2, 0.6];

const store = inject(ROOM_KEY);
const view = computed(() => store.state.view);
const isHost = computed(() => view.value.me?.isHost);
const prompts = computed(() => view.value.prompts);
const unusedCount = computed(() => prompts.value.filter((p) => !p.used).length);

// unused first, newest first within each group
const sorted = computed(() => [...prompts.value].reverse().sort((a, b) => Number(a.used) - Number(b.used)));

const draft = ref('');

/** Add the typed prompt. */
async function add() {
	const res = await store.addPrompt(draft.value);
	if (res.ok)
		draft.value = '';
}

/**
 * Confirm starting a Chat Toys game with no chats linked.
 *
 * @returns {boolean} go ahead
 */
function confirmMode() {
	if (view.value.settings.mode === 'chattoys' && view.value.chats.length === 0)
		return window.confirm('Chat Toys mode is on but no chats are linked, so every vote will be picked at random. Start anyway?');
	return true;
}

/** @param {Object} p - prompt */
function startWith(p) {
	if (confirmMode())
		store.startStory({ promptId: p.id });
}

/** Start with a random (preferably unused) prompt. */
function startRandom() {
	if (confirmMode())
		store.startStory({ random: true });
}
</script>

<style scoped>
.head h2 {
	margin: 0;
}

.add {
	margin: 0.9rem 0 0.4rem;
	flex-wrap: nowrap;
}

.chat-hint {
	font-size: 0.85rem;
	margin: 0;
}

.wall {
	list-style: none;
	padding: 0;
	margin: 1.2rem 0 0;
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
	gap: 1rem;
}

.note {
	position: relative;
	background: var(--sticky);
	border: 2px solid var(--ink);
	border-radius: 4px 4px 14px 4px;
	box-shadow: var(--shadow-sm);
	padding: 0.7rem 0.8rem 0.6rem;
	transform: rotate(var(--tilt));
	display: flex;
	flex-direction: column;
	transition: transform 0.2s;
}

.note:hover {
	transform: rotate(0) scale(1.02);
	z-index: 1;
}

.note.chat {
	background: var(--sticky-pink);
}

.note.used {
	opacity: 0.55;
	background: #f1f1f1;
}

.text {
	font-family: var(--font-display);
	font-weight: 500;
	font-size: 1.08rem;
	line-height: 1.3;
	flex: 1;
	overflow-wrap: anywhere;
}

.meta {
	display: flex;
	align-items: center;
	gap: 0.4rem;
	font-size: 0.78rem;
	font-weight: 700;
	margin-bottom: 0.4rem;
}

.by {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.used-chip {
	font-size: 0.68rem;
}

.actions {
	display: flex;
	gap: 0.35rem;
	justify-content: flex-end;
}

.empty {
	margin: 1.2rem 0 0.3rem;
	font-style: italic;
}

.note-enter-active { animation: pop-in 0.45s cubic-bezier(0.2, 0.9, 0.3, 1.3) both; }
.note-leave-active { transition: all 0.25s ease; }
.note-leave-to { opacity: 0; transform: scale(0.8); }
</style>
