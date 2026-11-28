<!--
	SettingsPanel.vue
	-----------------

	Game settings. The host edits; everyone else sees them read-only.
	Limits come from shared/settings.js, the same schema the server uses.
-->
<template>
	<div class="card settings">
		<h2>⚙️ Game settings <span v-if="!isHost" class="faint small">(the host sets these)</span></h2>

		<fieldset :disabled="!isHost">
			<div class="group">
				<span class="group-label">Mode</span>
				<div class="seg">
					<button type="button" :class="{ on: s.mode === 'web' }" @click="set('mode', 'web')">
						🖊️ Web<br><small>Round-robin, one writer at a time</small>
					</button>
					<button
						type="button"
						:class="{ on: s.mode === 'chattoys' }"
						:disabled="!view.chats.length && s.mode !== 'chattoys'"
						:title="view.chats.length ? '' : 'Link a Chat-Toys plugin to this room first'"
						@click="set('mode', 'chattoys')"
					>
						🧸 Chat Toys<br>
						<small v-if="view.chats.length">{{ view.chats.length }} {{ view.chats.length === 1 ? 'chat' : 'chats' }} linked · chat votes</small>
						<small v-else>Needs the plugin linked</small>
					</button>
				</div>
			</div>

			<div class="group">
				<span class="group-label">The story ends…</span>
				<div class="seg three">
					<button type="button" :class="{ on: s.endMode === 'rounds' }" @click="set('endMode', 'rounds')">
						after rounds
					</button>
					<button type="button" :class="{ on: s.endMode === 'turns' }" @click="set('endMode', 'turns')">
						after N turns
					</button>
					<button type="button" :class="{ on: s.endMode === 'manual' }" @click="set('endMode', 'manual')">
						when the host says
					</button>
				</div>
				<label v-if="s.endMode === 'rounds'" class="inline">
					<input type="number" class="input num" :min="SCHEMA.rounds.min" :max="SCHEMA.rounds.max" :value="s.rounds" @change="setInt('rounds', $event)">
					<span v-if="s.mode === 'web'">{{ s.rounds === 1 ? 'turn' : 'turns' }} each ({{ s.rounds * playerCount }} lines with {{ playerCount }} {{ playerCount === 1 ? 'writer' : 'writers' }})</span>
					<span v-else>{{ s.rounds === 1 ? 'turn' : 'turns' }} ({{ s.rounds }} lines, chat picks each one)</span>
				</label>
				<label v-if="s.endMode === 'turns'" class="inline">
					<input type="number" class="input num" :min="SCHEMA.totalTurns.min" :max="SCHEMA.totalTurns.max" :value="s.totalTurns" @change="setInt('totalTurns', $event)">
					<span>turns total</span>
				</label>
				<p v-if="unevenWarning" class="warn">⚖️ {{ unevenWarning }}</p>
				<p v-if="s.endMode === 'manual'" class="faint small">The host presses <b>Final turn next</b> to wrap it up.</p>
			</div>

			<div v-if="s.mode === 'chattoys'" class="group">
				<span class="group-label">Who writes each turn</span>
				<div class="seg">
					<button type="button" :class="{ on: s.writersMode === 'everyone' }" @click="set('writersMode', 'everyone')">
						Everyone<br><small>Chat picks from all the lines</small>
					</button>
					<button type="button" :class="{ on: s.writersMode === 'pairs' }" @click="set('writersMode', 'pairs')">
						Two at a time<br><small>Head-to-head, round-robin pairs</small>
					</button>
				</div>
			</div>

			<div v-if="s.mode === 'web' || s.writersMode === 'pairs'" class="group">
				<span class="group-label">Turn order</span>
				<div class="seg">
					<button type="button" :class="{ on: s.orderMode === 'fixed' }" @click="set('orderMode', 'fixed')">
						Fixed<br><small>The order in the writers list</small>
					</button>
					<button type="button" :class="{ on: s.orderMode === 'shuffle' }" @click="set('orderMode', 'shuffle')">
						Shuffle each round<br><small>Never twice in a row</small>
					</button>
				</div>
			</div>

			<div v-if="s.mode === 'chattoys'" class="group timers">
				<span class="group-label">Timers (seconds)</span>
				<label class="timer"><span>✍️ Write</span><input type="number" class="input num" :min="SCHEMA.writeSeconds.min" :max="SCHEMA.writeSeconds.max" :value="s.writeSeconds" @change="setInt('writeSeconds', $event)"></label>
				<label class="timer"><span>🗳️ Vote</span><input type="number" class="input num" :min="SCHEMA.voteSeconds.min" :max="SCHEMA.voteSeconds.max" :value="s.voteSeconds" @change="setInt('voteSeconds', $event)"></label>
				<label class="timer"><span>🎉 Reveal</span><input type="number" class="input num" :min="SCHEMA.revealSeconds.min" :max="SCHEMA.revealSeconds.max" :value="s.revealSeconds" @change="setInt('revealSeconds', $event)"></label>
			</div>

			<div v-if="s.mode === 'chattoys'" class="group toggles">
				<label class="toggle"><input type="checkbox" :checked="s.hideAuthors" @change="set('hideAuthors', $event.target.checked)"> Hide who wrote each line until the vote ends</label>
				<label class="toggle"><input type="checkbox" :checked="s.allowBareVotes" @change="set('allowBareVotes', $event.target.checked)"> Count a chat message that's just a letter (<code>b</code>, <code>B!</code>) as a vote</label>
				<label class="toggle"><input type="checkbox" :checked="s.voteWeighting === 'equal'" @change="set('voteWeighting', $event.target.checked ? 'equal' : 'raw')"> Every linked chat counts equally (so one big chat can't decide everything)</label>
			</div>

			<div class="group toggles">
				<label v-if="s.mode === 'web'" class="toggle"><input type="checkbox" :checked="s.liveTyping" @change="set('liveTyping', $event.target.checked)"> Show the line being typed live on the OBS widget</label>
				<label class="inline">
					<span>Max line length</span>
					<input type="number" class="input num" :min="SCHEMA.maxLineLength.min" :max="SCHEMA.maxLineLength.max" :value="s.maxLineLength" @change="setInt('maxLineLength', $event)">
					<span>characters</span>
				</label>
				<label v-if="s.mode === 'web'" class="inline">
					<span>Turn time limit</span>
					<input type="number" class="input num" :min="SCHEMA.turnTimeout.min" :max="SCHEMA.turnTimeout.max" :value="s.turnTimeout" @change="setInt('turnTimeout', $event)">
					<span>seconds <span class="faint">(0 = none; when time's up, whatever they typed is submitted)</span></span>
				</label>
			</div>
		</fieldset>
	</div>
</template>

<script setup>
import { computed, inject } from 'vue';
import { ROOM_KEY } from '../../lib/roomStore.js';
import { SETTINGS_SCHEMA as SCHEMA } from '@shared/settings.js';

const store = inject(ROOM_KEY);
const view = computed(() => store.state.view);
const s = computed(() => view.value.settings);
const isHost = computed(() => view.value.me?.isHost);
const playerCount = computed(() => Math.max(1, view.value.players.filter((p) => p.status === 'active').length));

const unevenWarning = computed(() => {
	if (s.value.mode !== 'web' || s.value.endMode !== 'turns')
		return '';
	const n = playerCount.value;
	const t = s.value.totalTurns;
	if (n < 2 || t % n === 0)
		return '';
	const lo = Math.floor(t / n);
	const extra = t % n;
	const names = view.value.players.filter((p) => p.status === 'active').map((p) => p.name);
	const lucky = s.value.orderMode === 'fixed' ? names.slice(0, extra).join(', ') : `${extra} of you`;
	return `${t} turns for ${n} writers isn't even: ${lucky} will get ${lo + 1} turns, the rest get ${lo}.`;
});

/**
 * Send one setting.
 *
 * @param {string} key
 * @param {*} value
 */
function set(key, value) {
	if (isHost.value && s.value[key] !== value)
		store.updateSettings({ [key]: value });
}

/**
 * Send a number input's value.
 *
 * @param {string} key
 * @param {Event} e
 */
function setInt(key, e) {
	set(key, parseInt(e.target.value, 10));
}
</script>

<style scoped>
.small {
	font-size: 0.85rem;
	font-weight: 400;
	font-family: var(--font-body);
}

fieldset {
	border: none;
	padding: 0;
	margin: 0;
}

fieldset:disabled .seg button:not(.on) {
	opacity: 0.5;
}

.group {
	margin-top: 1.1rem;
}

.group-label {
	display: block;
	font-weight: 800;
	font-size: 0.85rem;
	text-transform: uppercase;
	letter-spacing: 0.06em;
	color: var(--ink-soft);
	margin-bottom: 0.4rem;
}

.seg {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 0.6rem;
}

.seg.three {
	grid-template-columns: repeat(3, 1fr);
}

.seg button {
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 1rem;
	text-align: left;
	color: var(--ink);
	background: #fff;
	border: 2.5px solid var(--ink);
	border-radius: 12px;
	padding: 0.55rem 0.75rem;
	cursor: pointer;
	line-height: 1.25;
	transition: background 0.15s, transform 0.1s;
}

.seg button small {
	font-family: var(--font-body);
	font-weight: 400;
	font-size: 0.8rem;
	color: var(--ink-soft);
}

.seg button.on {
	background: var(--sticky-blue);
	box-shadow: var(--shadow-sm);
	transform: translate(-1px, -1px);
}

.seg button:disabled {
	cursor: not-allowed;
	opacity: 0.5;
}

.inline {
	display: flex;
	align-items: center;
	gap: 0.6rem;
	margin-top: 0.6rem;
	flex-wrap: wrap;
}

.num {
	width: 5.5rem;
	padding: 0.35em 0.5em;
	text-align: center;
}

.warn {
	background: var(--sticky);
	border: 2px solid var(--ink);
	border-radius: 10px;
	padding: 0.4rem 0.7rem;
	font-size: 0.9rem;
	margin: 0.6rem 0 0;
}

.timers {
	display: flex;
	flex-wrap: wrap;
	gap: 0.8rem;
	align-items: flex-end;
}

.timers .group-label {
	width: 100%;
	margin-bottom: 0;
}

.timer {
	display: flex;
	flex-direction: column;
	font-weight: 800;
	font-size: 0.9rem;
}

.toggles {
	display: flex;
	flex-direction: column;
	gap: 0.5rem;
}

.toggle {
	display: flex;
	gap: 0.55rem;
	align-items: flex-start;
	cursor: pointer;
}

.toggle input {
	width: 1.15rem;
	height: 1.15rem;
	margin-top: 0.2rem;
	accent-color: var(--accent);
	flex: none;
}

@media (max-width: 560px) {
	.seg, .seg.three {
		grid-template-columns: 1fr;
	}
}
</style>
