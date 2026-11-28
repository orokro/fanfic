<!--
	MeBadge.vue
	-----------

	"You are 🦊 Greg" with a little editor for your name and avatar, plus a
	Leave button.
-->
<template>
	<div class="me-badge">
		<template v-if="!editing">
			<Avatar :player="me" :size="44" :crown="me.isHost" />
			<div class="who">
				<span class="faint small">You are</span>
				<b>{{ me.name }}</b>
			</div>
			<button class="btn small ghost" @click="startEdit">Edit</button>
		</template>
		<form v-else class="edit" @submit.prevent="save">
			<div class="emojis">
				<button
					v-for="e in EMOJIS"
					:key="e"
					type="button"
					class="emoji-btn"
					:class="{ on: e === emoji, taken: takenEmojis.has(e) && e !== me.emoji }"
					@click="emoji = e"
				>{{ e }}</button>
			</div>
			<div class="row">
				<input v-model.trim="name" class="input grow" maxlength="24" placeholder="Display name">
				<button class="btn small green">Save</button>
				<button type="button" class="btn small ghost" @click="editing = false">Cancel</button>
			</div>
			<button type="button" class="btn small ghost leave" @click="leave">Leave this room</button>
		</form>
	</div>
</template>

<script setup>
import { computed, inject, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ROOM_KEY } from '../../lib/roomStore.js';
import Avatar from '../shared/Avatar.vue';

/** Must match the server's list in Room.js. */
const EMOJIS = ['🦊', '🐙', '🦄', '🐸', '🐼', '🦖', '🐝', '🦉', '🐧', '🐯', '🦩', '🐨', '🦔', '🐳', '🦜', '🐢', '🦁', '🐌'];

const store = inject(ROOM_KEY);
const router = useRouter();
const me = computed(() => store.state.view.me);
const takenEmojis = computed(() => new Set(store.state.view.players.map((p) => p.emoji)));

const editing = ref(false);
const name = ref('');
const emoji = ref('');

/** Open the editor with current values. */
function startEdit() {
	name.value = me.value.name;
	emoji.value = me.value.emoji;
	editing.value = true;
}

/** Save name + emoji. */
async function save() {
	const res = await store.setProfile({ name: name.value, emoji: emoji.value });
	if (res.ok)
		editing.value = false;
}

/** Leave the room on this device. */
async function leave() {
	if (!window.confirm('Leave this room? You can rejoin with the password.'))
		return;
	await store.leave();
	router.push('/');
}
</script>

<style scoped>
.me-badge {
	display: flex;
	align-items: center;
	gap: 0.7rem;
	background: #fff;
	border: var(--border);
	border-radius: 999px;
	padding: 0.35rem 0.5rem 0.35rem 0.4rem;
	box-shadow: var(--shadow-sm);
}

.me-badge:has(.edit) {
	border-radius: var(--radius);
	padding: 0.8rem;
	max-width: 420px;
}

.who {
	display: flex;
	flex-direction: column;
	line-height: 1.1;
	padding-right: 0.3rem;
}

.small {
	font-size: 0.75rem;
}

.edit {
	display: flex;
	flex-direction: column;
	gap: 0.6rem;
}

.emojis {
	display: flex;
	flex-wrap: wrap;
	gap: 0.25rem;
}

.emoji-btn {
	font-size: 1.3rem;
	width: 2.2rem;
	height: 2.2rem;
	border-radius: 50%;
	border: 2px solid transparent;
	background: transparent;
	cursor: pointer;
}

.emoji-btn.on {
	border-color: var(--ink);
	background: var(--sticky);
}

.emoji-btn.taken {
	opacity: 0.35;
}

.leave {
	align-self: flex-start;
	color: var(--danger);
	border-color: var(--danger);
}
</style>
