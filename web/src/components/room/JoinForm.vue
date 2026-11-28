<!--
	JoinForm.vue
	------------

	Shown on /r/:code when we have no saved seat: name + password.
-->
<template>
	<form class="card tape join-form" @submit.prevent="submit">
		<h2>Join room <span class="code">{{ code }}</span></h2>
		<p class="muted">Ask the host for the password.</p>
		<label class="field">
			<span>Password</span>
			<input v-model.trim="password" class="input" placeholder="taco-otter-42" autocomplete="off" required>
		</label>
		<label class="field">
			<span>Your display name</span>
			<input v-model.trim="name" class="input" maxlength="24" placeholder="e.g. CoolStreamer" autocomplete="nickname" required>
		</label>
		<button class="btn blue big" :disabled="busy || !password || !name">{{ busy ? 'Joining…' : 'Join the story' }}</button>
		<p v-if="error" class="error">{{ error }}</p>
	</form>
</template>

<script setup>
import { inject, ref } from 'vue';
import { ROOM_KEY } from '../../lib/roomStore.js';
import { getName } from '../../lib/storage.js';

const props = defineProps({
	code: { type: String, required: true },
	initialPassword: { type: String, default: '' },
	initialName: { type: String, default: '' },
	error: { type: String, default: '' },
});

const store = inject(ROOM_KEY);
const password = ref(props.initialPassword);
const name = ref(props.initialName || getName());
const busy = ref(false);

/**
 * Join with the form values.
 */
async function submit() {
	busy.value = true;
	await store.joinWithPassword({ name: name.value, password: password.value });
	busy.value = false;
}
</script>

<style scoped>
.join-form {
	max-width: 440px;
	margin: 2.5rem auto;
}

.join-form .btn {
	width: 100%;
}

.code {
	font-family: var(--font-display);
	letter-spacing: 0.15em;
	color: var(--accent);
}

.error {
	color: var(--danger);
	font-weight: 800;
	margin: 0.8rem 0 0;
}
</style>
