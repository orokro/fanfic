<!--
	Landing.vue
	-----------

	Start a room or join one, a quick how-it-works strip, and the
	(unofficial) Chat-Toys plugin download.
-->
<template>
	<section class="hero">
		<h1 class="title">
			Pass the plot.<br>
			<span class="title-sub">Only peek at <u>one line</u>.</span>
		</h1>
		<p class="lead on-rule">{{ BRAND.tagline }} Your audience watches the whole story unfold on stream while you write blind.</p>
	</section>

	<section class="cards">
		<form class="card tape tilt-l start" @submit.prevent="create">
			<h2>✨ Start a room</h2>
			<p class="muted">You'll be the host. You pick the prompts and run the game.</p>
			<label class="field">
				<span>Your display name</span>
				<input v-model.trim="hostName" class="input" maxlength="24" placeholder="e.g. CoolStreamer" autocomplete="nickname" required>
			</label>
			<button class="btn primary big" :disabled="busy || !hostName">
				{{ busy === 'create' ? 'Making a room…' : 'Make a room' }}
			</button>
			<p v-if="createError" class="error">{{ createError }}</p>
		</form>

		<form class="card tape tilt-r join" @submit.prevent="join">
			<h2>🚪 Join a room</h2>
			<label class="field">
				<span>Room code</span>
				<input v-model="code" class="input code" maxlength="5" placeholder="ABCDE" autocomplete="off" required @input="code = code.toUpperCase().replace(/[^A-Z]/g, '')">
			</label>
			<label class="field">
				<span>Password</span>
				<input v-model.trim="password" class="input" placeholder="taco-otter-42" autocomplete="off" required>
			</label>
			<label class="field">
				<span>Your display name</span>
				<input v-model.trim="joinName" class="input" maxlength="24" placeholder="e.g. CoolStreamer" autocomplete="nickname" required>
			</label>
			<button class="btn blue big" :disabled="busy || code.length !== 5 || !password || !joinName">
				{{ busy === 'join' ? 'Checking…' : 'Join' }}
			</button>
			<p v-if="joinError" class="error">{{ joinError }}</p>
		</form>
	</section>

	<section class="how">
		<h2 class="center">How it works</h2>
		<ol class="steps">
			<li class="sticky step" style="--r: -2deg">
				<span class="num">1</span>
				<b>Gather writers</b>
				Make a room and share the code + password with your fellow streamers.
			</li>
			<li class="sticky step" style="--r: 1.5deg; background: var(--sticky-pink)">
				<span class="num">2</span>
				<b>Pick a prompt</b>
				Everyone throws prompts in. The host picks one (or rolls the dice).
			</li>
			<li class="sticky step" style="--r: -1deg; background: var(--sticky-blue)">
				<span class="num">3</span>
				<b>Write blind</b>
				On your turn you see only the line before yours. Add one sentence and pass the note.
			</li>
			<li class="sticky step" style="--r: 2deg; background: var(--sticky-green)">
				<span class="num">4</span>
				<b>The big reveal</b>
				Chat watched it all happen on the OBS widget. Now you finally read the whole thing.
			</li>
		</ol>
	</section>

	<section class="plugin card">
		<div class="plugin-text">
			<h2>🧸 Got Chat-Toys?</h2>
			<p>
				With the Chat-Toys plugin, <b>chat votes</b> on which line goes into the story
				(<code>!sentence B</code>) and can suggest prompts (<code>!prompt …</code>).
				Only one streamer needs it, but every streamer who installs it adds their chat's votes.
			</p>
			<p class="muted small">
				Unofficial and friends-only: it's not in the Chat-Toys shop. Download the zip, then in Chat-Toys use
				<b>Import zip</b> (or drop it in your plugins folder). Needs Chat-Toys 0.6.0 or newer.
			</p>
		</div>
		<a class="btn yellow" :href="BRAND.pluginZip" download>⬇ Download plugin</a>
	</section>
</template>

<script setup>
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { BRAND } from '../lib/brand.js';
import { getName, setName, setToken } from '../lib/storage.js';
import { api } from '../lib/api.js';

const router = useRouter();

const hostName = ref(getName());
const joinName = ref(getName());
const code = ref('');
const password = ref('');
const busy = ref('');
const createError = ref('');
const joinError = ref('');


/**
 * Create a room over REST, save the host token, go to the room.
 */
async function create() {
	busy.value = 'create';
	createError.value = '';
	try {
		const res = await api('/api/rooms', { json: { hostName: hostName.value } });
		if (!res.ok)
			throw new Error(res.error);
		setName(hostName.value);
		setToken(res.code, res.token);
		router.push({ path: `/r/${res.code}`, state: { justCreated: true } });
	}
	catch (e) {
		createError.value = e.message || 'Couldn\'t make a room. Try again?';
	}
	finally {
		busy.value = '';
	}
}


/**
 * Check the code exists, then hand the password to the room page.
 */
async function join() {
	busy.value = 'join';
	joinError.value = '';
	try {
		const res = await api(`/api/rooms/${code.value}`);
		if (!res.ok)
			throw new Error(res.error);
		if (!res.exists)
			throw new Error('No room with that code. Check the letters?');
		setName(joinName.value);
		router.push({ path: `/r/${code.value}`, state: { password: password.value, name: joinName.value } });
	}
	catch (e) {
		joinError.value = e.message;
	}
	finally {
		busy.value = '';
	}
}
</script>

<style scoped>
.hero {
	padding: 2.2rem 0 1.5rem;
	max-width: 760px;
}

.title {
	font-size: clamp(2.4rem, 6vw, 4.2rem);
	line-height: 1.02;
	margin-bottom: 0.4em;
}

.title-sub {
	color: var(--accent);
}

.title-sub u {
	text-decoration-color: var(--yellow);
	text-decoration-thickness: 0.18em;
	text-underline-offset: 0.08em;
}

.lead {
	position: relative;
	top: -3px; /* baseline onto a ruling line (see .on-rule) */
	font-size: 1.2rem;
	color: var(--ink-soft);
	max-width: 620px;
}

.cards {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
	gap: 2.2rem;
	margin: 1.5rem 0 3rem;
}

.cards .card {
	padding: 1.6rem 1.6rem 1.4rem;
}

.cards .btn.big {
	width: 100%;
}

.error {
	color: var(--danger);
	font-weight: 800;
	margin: 0.8rem 0 0;
}

.how h2 {
	font-size: 2rem;
	margin-bottom: 1.2rem;
}

.steps {
	list-style: none;
	padding: 0;
	margin: 0 0 3rem;
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
	gap: 1.2rem;
}

.step {
	transform: rotate(var(--r));
	position: relative;
	padding: 1.1rem 1rem 1rem;
	line-height: 1.4;
}

.step b {
	display: block;
	font-family: var(--font-display);
	font-size: 1.2rem;
	margin-bottom: 0.2rem;
}

.num {
	position: absolute;
	top: -14px;
	right: 10px;
	width: 2rem;
	height: 2rem;
	border-radius: 50%;
	background: var(--ink);
	color: #fff;
	font-family: var(--font-display);
	font-weight: 700;
	display: flex;
	align-items: center;
	justify-content: center;
}

.plugin {
	display: flex;
	gap: 1.5rem;
	align-items: center;
	flex-wrap: wrap;
	background: #fff8e6;
}

.plugin-text {
	flex: 1;
	min-width: 260px;
}

.small {
	font-size: 0.9rem;
}
</style>
