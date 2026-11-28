<!--
	WidgetApp.vue
	-------------

	/w/:code?k=VIEWKEY - the website's OBS widget. Connects as a widget,
	keeps the latest view and live draft, and hands them to WidgetStage.

	URL params:
	  k       view key (required)
	  theme   notebook | parchment | neon | comic
	  scale   0.5 - 2 (font + layout size)
	  lines   max lines visible (0 = all, scrolling)
	  bg      1 = opaque panel
	  scores  0 = hide the final scoreboard
-->
<template>
	<WidgetStage :view="view" :draft="draft" :status="status" :options="options" />
</template>

<script setup>
import { onUnmounted, ref } from 'vue';
import { io } from 'socket.io-client';
import { C2S, S2C } from '@shared/protocol.js';
import { syncClock } from '../lib/clock.js';
import WidgetStage from './WidgetStage.vue';

const params = new URLSearchParams(window.location.search);
const code = (window.location.pathname.split('/')[2] || '').toUpperCase();
const key = params.get('k') || '';

/**
 * Read a number param within limits.
 *
 * @param {string} name
 * @param {number} fallback
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function numParam(name, fallback, min, max) {
	const n = parseFloat(params.get(name));
	return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

const options = {
	theme: ['notebook', 'parchment', 'neon', 'comic'].includes(params.get('theme')) ? params.get('theme') : 'notebook',
	scale: numParam('scale', 1, 0.5, 2),
	lines: Math.round(numParam('lines', 0, 0, 50)),
	bg: params.get('bg') === '1',
	scores: params.get('scores') !== '0',
};

const view = ref(null);
const draft = ref(null);
const status = ref('');

const socket = io({ transports: ['websocket', 'polling'], reconnectionDelayMax: 5000 });

/** Join (or re-join after a reconnect). */
function join() {
	socket.emit(C2S.WIDGET_JOIN, { code, key }, (res) => {
		status.value = res?.ok ? '' : (res?.error || 'Couldn\'t connect');
	});
}

socket.on('connect', join);
socket.on('disconnect', () => (status.value = 'Reconnecting…'));
socket.on(S2C.VIEW, (v) => {
	syncClock(v.serverNow);
	view.value = v;
	if (v.draft !== undefined)
		draft.value = v.draft;
});
socket.on(S2C.DRAFT, (d) => {
	if (typeof d.text === 'string')
		draft.value = d;
});

if (!code || !key)
	status.value = 'This widget URL is missing its room code or key.';

onUnmounted(() => socket.close());
</script>
