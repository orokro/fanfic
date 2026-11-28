<!--
	PlayersPanel.vue
	----------------

	Who's here: avatar, name, online dot, Chat-Toys badge. The host can
	reorder (fixed turn order), kick, or hand over hosting.
-->
<template>
	<div class="card players">
		<div class="row head">
			<h3 class="grow">✍️ Writers <span class="faint">({{ players.length }})</span></h3>
			<span v-if="view.chats.length" class="chip chats" :title="chatTitle">🧸 {{ view.chats.length }} {{ view.chats.length === 1 ? 'chat' : 'chats' }} linked</span>
		</div>
		<p v-if="isHost && players.length > 1" class="hint faint">Drag to set the turn order.</p>
		<ol class="list">
			<li
				v-for="(p, i) in players"
				:key="p.id"
				class="player"
				:class="{ me: p.id === view.me.id, dragging: dragId === p.id, over: overIndex === i }"
				:draggable="isHost"
				@dragstart="dragId = p.id"
				@dragend="dragId = null; overIndex = null"
				@dragover.prevent="overIndex = i"
				@drop.prevent="drop(i)"
			>
				<span class="order faint">{{ i + 1 }}</span>
				<span class="av">
					<Avatar :player="p" :size="34" :dim="!p.connected" :crown="p.isHost" />
					<span class="dot" :class="{ on: p.connected }" :title="p.connected ? 'online' : 'offline'" />
				</span>
				<span class="name">
					{{ p.name }}
					<span v-if="p.id === view.me.id" class="faint">(you)</span>
				</span>
				<span v-if="p.chatLinked" class="badge" title="Their Chat-Toys is linked: their chat can vote">🧸</span>
				<span v-if="p.status === 'away'" class="chip away">away</span>
				<span v-if="isHost && p.id !== view.me.id" class="host-actions">
					<button class="btn icon ghost" title="Make host" @click="makeHost(p)">👑</button>
					<button class="btn icon ghost" title="Kick" @click="kick(p)">🥾</button>
				</span>
			</li>
		</ol>
	</div>
</template>

<script setup>
import { computed, inject, ref } from 'vue';
import { ROOM_KEY } from '../../lib/roomStore.js';
import Avatar from '../shared/Avatar.vue';

const store = inject(ROOM_KEY);
const view = computed(() => store.state.view);
const players = computed(() => view.value.players);
const isHost = computed(() => view.value.me?.isHost);
const chatTitle = computed(() => view.value.chats.map((c) => c.channel).join(', '));

const dragId = ref(null);
const overIndex = ref(null);

/**
 * Drop the dragged player at a position and send the new order.
 *
 * @param {number} index
 */
function drop(index) {
	const ids = players.value.map((p) => p.id);
	const from = ids.indexOf(dragId.value);
	if (from === -1)
		return;
	ids.splice(index, 0, ids.splice(from, 1)[0]);
	dragId.value = null;
	overIndex.value = null;
	store.reorder(ids);
}

/** @param {Object} p */
function kick(p) {
	if (window.confirm(`Kick ${p.name} out of the room?`))
		store.kick(p.id);
}

/** @param {Object} p */
function makeHost(p) {
	if (window.confirm(`Make ${p.name} the host? You'll lose host controls.`))
		store.makeHost(p.id);
}
</script>

<style scoped>
.head h3 {
	margin: 0;
}

.chats {
	background: var(--sticky);
}

.hint {
	font-size: 0.8rem;
	margin: 0.2rem 0 0;
}

.list {
	list-style: none;
	padding: 0;
	margin: 0.7rem 0 0;
}

.player {
	display: flex;
	align-items: center;
	gap: 0.55rem;
	padding: 0.45rem 0.4rem;
	border-radius: 10px;
	border: 2px solid transparent;
	transition: background 0.15s;
}

.player[draggable='true'] {
	cursor: grab;
}

.player.me {
	background: var(--sticky-blue);
}

.player.dragging {
	opacity: 0.4;
}

.player.over {
	border-color: var(--blue);
	border-style: dashed;
}

.order {
	width: 1.1rem;
	text-align: right;
	font-weight: 800;
	font-size: 0.85rem;
}

.name {
	flex: 1;
	font-weight: 800;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.away {
	background: #eee;
}

.av {
	position: relative;
	display: inline-flex;
}

.dot {
	position: absolute;
	right: -2px;
	bottom: -2px;
	width: 12px;
	height: 12px;
	border-radius: 50%;
	background: #ccc;
	border: 1.5px solid var(--ink);
	flex: none;
}

.dot.on {
	background: var(--green);
}

.host-actions {
	display: flex;
	gap: 0.2rem;
	opacity: 0;
	transition: opacity 0.15s;
}

.player:hover .host-actions,
.player:focus-within .host-actions {
	opacity: 1;
}

@media (hover: none) {
	.host-actions {
		opacity: 1;
	}
}

.host-actions .btn {
	font-size: 0.85rem;
	width: 1.9em;
	height: 1.9em;
	box-shadow: none;
}
</style>
