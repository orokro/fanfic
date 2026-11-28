<!--
	LobbyView.vue
	-------------

	The lobby: share details, players, prompts, game settings and (for the
	host) the widget link and the start controls.
-->
<template>
	<div class="lobby">
		<div class="lobby-head">
			<div>
				<h1 class="lobby-title">The Lobby</h1>
				<p class="muted lobby-sub on-rule">
					<template v-if="me?.isHost">Add some prompts, tweak the settings, then pick a prompt to start.</template>
					<template v-else>Throw some prompts in while {{ hostName }} gets things ready.</template>
				</p>
			</div>
			<MeBadge />
		</div>

		<div class="grid">
			<div class="col-side">
				<ShareCard :highlight="justCreated" />
				<PlayersPanel />
				<WidgetCard v-if="me?.isHost" />
				<div v-if="view.archive.length" class="card archive">
					<h3>📚 Past stories</h3>
					<ul>
						<li v-for="a in view.archive.slice(0, 8)" :key="a.slug">
							<RouterLink :to="`/s/${a.slug}`" target="_blank">{{ a.prompt }}</RouterLink>
							<span class="faint"> · {{ a.lines }} lines</span>
						</li>
					</ul>
				</div>
			</div>
			<div class="col-main">
				<PromptsPanel />
				<SettingsPanel />
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed, inject } from 'vue';
import { ROOM_KEY } from '../../lib/roomStore.js';
import ShareCard from './ShareCard.vue';
import PlayersPanel from './PlayersPanel.vue';
import PromptsPanel from './PromptsPanel.vue';
import SettingsPanel from './SettingsPanel.vue';
import WidgetCard from './WidgetCard.vue';
import MeBadge from './MeBadge.vue';

defineProps({
	justCreated: { type: Boolean, default: false },
});

const store = inject(ROOM_KEY);
const view = computed(() => store.state.view);
const me = computed(() => view.value.me);
const hostName = computed(() => view.value.players.find((p) => p.isHost)?.name || 'the host');
</script>

<style scoped>
.lobby-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 1rem;
	flex-wrap: wrap;
	margin: 0.5rem 0 1.4rem;
}

.lobby-title {
	font-size: 2.6rem;
	margin: 0;
}

/* puts the subtitle's baseline on a ruling line (see .on-rule) */
.lobby-sub {
	margin-top: 13px;
}

.grid {
	display: grid;
	grid-template-columns: minmax(280px, 360px) 1fr;
	gap: 1.8rem;
	align-items: start;
}

@media (max-width: 900px) {
	.grid {
		grid-template-columns: 1fr;
	}
}

.col-side, .col-main {
	display: flex;
	flex-direction: column;
	gap: 1.6rem;
	min-width: 0;
}

.archive ul {
	margin: 0;
	padding-left: 1.1rem;
}

.archive li {
	margin-bottom: 0.3rem;
}
</style>
