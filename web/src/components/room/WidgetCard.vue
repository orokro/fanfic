<!--
	WidgetCard.vue
	--------------

	Host only: the OBS browser-source URL with a theme / size builder.
-->
<template>
	<div class="card widget-card">
		<h3>📺 OBS widget</h3>
		<p class="muted small">Add a <b>Browser Source</b> in OBS with this URL. Every streamer can use the same link. It shows the whole story, so <b>don't open it yourself</b> while you're playing!</p>

		<div class="opts">
			<label>
				<span>Theme</span>
				<select v-model="theme" class="input">
					<option value="notebook">📓 Notebook</option>
					<option value="parchment">📜 Parchment</option>
					<option value="neon">🌃 Neon (dark)</option>
					<option value="comic">💥 Comic</option>
				</select>
			</label>
			<label>
				<span>Size</span>
				<select v-model="scale" class="input">
					<option value="0.8">Small</option>
					<option value="1">Medium</option>
					<option value="1.3">Large</option>
					<option value="1.6">Huge</option>
				</select>
			</label>
			<label>
				<span>Lines shown</span>
				<select v-model="lines" class="input">
					<option value="0">All (scrolls)</option>
					<option value="4">Last 4</option>
					<option value="6">Last 6</option>
					<option value="10">Last 10</option>
				</select>
			</label>
			<label class="check">
				<input v-model="bg" type="checkbox"> Solid background panel
			</label>
		</div>

		<div class="url mono">{{ url }}</div>
		<button class="btn small blue full" @click="copy">📋 Copy widget URL</button>
		<p class="faint small tip">Suggested size: 600×800 (portrait) or 1000×560 (landscape).</p>
	</div>
</template>

<script setup>
import { computed, inject, ref } from 'vue';
import { ROOM_KEY } from '../../lib/roomStore.js';
import { copyText } from '../../lib/copy.js';
import { getPref, setPref } from '../../lib/storage.js';

const store = inject(ROOM_KEY);
const view = computed(() => store.state.view);

const theme = ref(getPref('widgetTheme', 'notebook'));
const scale = ref(getPref('widgetScale', '1'));
const lines = ref(getPref('widgetLines', '0'));
const bg = ref(getPref('widgetBg', false));

const url = computed(() => {
	const params = new URLSearchParams({ k: view.value.viewKey });
	if (theme.value !== 'notebook')
		params.set('theme', theme.value);
	if (scale.value !== '1')
		params.set('scale', scale.value);
	if (lines.value !== '0')
		params.set('lines', lines.value);
	if (bg.value)
		params.set('bg', '1');
	return `${window.location.origin}/w/${view.value.code}?${params}`;
});

/** Copy the URL and remember the choices. */
async function copy() {
	setPref('widgetTheme', theme.value);
	setPref('widgetScale', scale.value);
	setPref('widgetLines', lines.value);
	setPref('widgetBg', bg.value);
	const ok = await copyText(url.value);
	store.toast(ok ? 'Widget URL copied! Paste it into an OBS Browser Source.' : 'Couldn\'t copy. Select it by hand?', ok ? 'good' : 'error');
}
</script>

<style scoped>
.small {
	font-size: 0.88rem;
}

.opts {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 0.5rem 0.7rem;
	margin-bottom: 0.7rem;
}

.opts label span {
	display: block;
	font-size: 0.75rem;
	font-weight: 800;
	color: var(--ink-soft);
}

.opts .input {
	padding: 0.3em 0.5em;
	font-size: 0.95rem;
	border-width: 2px;
}

.check {
	display: flex;
	align-items: center;
	gap: 0.4rem;
	font-size: 0.85rem;
	font-weight: 700;
}

.url {
	font-size: 0.75rem;
	background: #f6f6f2;
	border: 2px dashed var(--ink-faint);
	border-radius: 8px;
	padding: 0.4rem 0.5rem;
	overflow-wrap: anywhere;
	margin-bottom: 0.6rem;
}

.full {
	width: 100%;
}

.tip {
	margin: 0.5rem 0 0;
}
</style>
