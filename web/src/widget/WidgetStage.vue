<!--
	WidgetStage.vue
	---------------

	What the OBS widget draws, as a pure function of the room view: no
	sockets here, so the website widget page and the Chat-Toys plugin
	widget both render this same component.

	  lobby    title card, writers, incoming chat prompts
	  story    the whole story growing, plus who's writing (Web) or the
	           write / vote / reveal panel (Chat Toys)
	  reveal   typewriter replay of the finished story, then scores
-->
<template>
	<div
		class="stage"
		:class="[`theme-${opts.theme}`, { solid: opts.bg }]"
		:style="{ '--scale': opts.scale }"
	>
		<div v-if="!view" class="pill">{{ status || 'Connecting…' }}</div>

		<template v-else>
			<div v-if="status" class="pill corner">{{ status }}</div>

			<!-- ======== LOBBY ======== -->
			<div v-if="view.phase === 'lobby'" class="panel lobby">
				<div class="brand">📖 {{ brand }}</div>
				<h1 class="big">A story is about to be written…</h1>
				<div class="avatars">
					<span v-for="p in members" :key="p.id" class="who">
						<Avatar :player="p" :size="38" :dim="!p.connected" />
						<span class="who-name">{{ p.name }}</span>
					</span>
				</div>
				<div v-if="chatPrompts.length" class="prompts">
					<div class="section-label">💬 Prompts from chat <span v-if="promptCommand">({{ promptCommand }} your idea)</span></div>
					<TransitionGroup name="pop" tag="div" class="prompt-notes">
						<div v-for="p in chatPrompts" :key="p.id" class="prompt-note">
							<span class="pn-text">{{ p.text }}</span>
							<span class="pn-by">{{ p.author }}</span>
						</div>
					</TransitionGroup>
				</div>
			</div>

			<!-- ======== STORY ======== -->
			<div v-else-if="view.phase === 'story' && story" class="panel story">
				<StoryScroll
					class="scroll"
					:prompt="story.prompt"
					:lines="story.lines"
					:max-lines="opts.lines"
					:ghost="ghost"
					:show-prompt-author="false"
					:star-player-id="opts.starPlayerId"
					compact
				/>

				<!-- Web mode footer -->
				<div v-if="story.mode === 'web' && story.web" class="footer">
					<Avatar v-if="story.web.current" :player="story.web.current" :size="30" wobble />
					<span v-if="story.paused">⏸ Paused</span>
					<span v-else-if="story.web.current">
						<b :style="{ color: story.web.current.color }">{{ story.web.current.name }}</b>
						{{ story.web.currentIsFinal ? 'is writing the FINAL line' : 'is writing the next line' }}…
					</span>
					<span class="grow" />
					<span class="count">{{ story.lines.length }}<template v-if="story.web.planned"> / {{ story.web.planned }}</template></span>
				</div>

				<!-- Chat Toys panel -->
				<div v-if="story.mode === 'chattoys' && ct" class="ct-panel" :class="ct.phase">
					<div class="ct-head">
						<span class="ct-phase">{{ ctHeadline }}</span>
						<Countdown :ends-at="ct.endsAt" :total="phaseTotal" :paused="story.paused" :size="Math.round(46 * opts.scale)" />
					</div>

					<div v-if="ct.phase === 'write'" class="writers">
						<span v-for="w in ct.writers" :key="w.id" class="writer" :class="{ done: ct.submitted.includes(w.id) }">
							<Avatar :player="w" :size="24" /> {{ ct.submitted.includes(w.id) ? '✅' : '✍️' }}
						</span>
					</div>

					<template v-else>
						<VoteBoard :candidates="ct.candidates" :tally="ct.tally" :phase="ct.phase" :winner="ct.winner" compact />
						<div v-if="ct.phase === 'vote'" class="vote-hint">
							Vote: <b>{{ voteCommand }} {{ labelsHint }}</b>
							<template v-if="bareVotes"> or just type the letter</template>
						</div>
					</template>
				</div>
			</div>

			<!-- ======== REVEAL ======== -->
			<div v-else-if="view.phase === 'reveal' && story" class="panel reveal">
				<div class="brand">✨ The finished story</div>
				<StoryScroll
					:key="story.slug"
					class="scroll"
					:prompt="story.prompt"
					:lines="story.lines"
					:reveal="true"
					:reveal-speed="34"
					:show-prompt-author="false"
					:star-player-id="opts.starPlayerId"
					compact
					@done="revealDone = true"
				/>
				<Scoreboard
					v-if="revealDone && opts.scores && story.mode === 'chattoys' && story.scores?.length"
					class="scores fade-up"
					:scores="story.scores"
					:lines="story.lines"
					compact
				/>
			</div>
		</template>
	</div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import Avatar from '../components/shared/Avatar.vue';
import StoryScroll from '../components/shared/StoryScroll.vue';
import Countdown from '../components/shared/Countdown.vue';
import VoteBoard from '../components/shared/VoteBoard.vue';
import Scoreboard from '../components/shared/Scoreboard.vue';

const props = defineProps({
	/** Widget or plugin view from the server (null while connecting). */
	view: { type: Object, default: null },
	/** Live-typing draft { playerId, text } (Web mode, if the room shows it). */
	draft: { type: Object, default: null },
	/** Small status message (connecting, errors). */
	status: { type: String, default: '' },
	brand: { type: String, default: 'Fanfic Collab' },
	/**
	 * Display options:
	 * { theme, scale, lines, bg, scores, voteCommand, promptCommand, bareVotes?, starPlayerId? }
	 */
	options: { type: Object, default: () => ({}) },
});

const opts = computed(() => ({
	theme: 'notebook',
	scale: 1,
	lines: 0,
	bg: false,
	scores: true,
	voteCommand: '!sentence',
	promptCommand: '',
	starPlayerId: null,
	...props.options,
}));

const story = computed(() => props.view?.story || null);
const ct = computed(() => story.value?.ct || null);
const members = computed(() => (props.view?.players || []).filter((p) => p.status !== 'kicked'));
const chatPrompts = computed(() => (props.view?.prompts || []).filter((p) => p.source === 'chat').slice(-6).reverse());
const voteCommand = computed(() => opts.value.voteCommand);
const promptCommand = computed(() => opts.value.promptCommand);

const revealDone = ref(false);
watch(() => story.value?.slug, () => (revealDone.value = false));

const ghost = computed(() => {
	const d = props.draft;
	const cur = story.value?.web?.current;
	if (!d || !cur || d.playerId !== cur.id || !d.text)
		return null;
	return { author: cur, text: d.text };
});

const phaseTotal = computed(() => {
	const s = props.view?.settings || {};
	return { write: s.writeSeconds || 75, vote: s.voteSeconds || 30, reveal: s.revealSeconds || 6 }[ct.value?.phase] || 30;
});

/** Mention bare-letter votes when the room allows them (and the host didn't hide it). */
const bareVotes = computed(() => !!props.view?.settings?.allowBareVotes && opts.value.bareVotes !== false);

const labelsHint = computed(() => {
	const labels = (ct.value?.candidates || []).map((c) => c.label);
	return labels.length > 1 ? `${labels[0]}–${labels[labels.length - 1]}` : (labels[0] || '');
});

const ctHeadline = computed(() => {
	const c = ct.value;
	if (!c)
		return '';
	if (props.view.story.paused)
		return '⏸ Paused';
	if (c.phase === 'write')
		return c.isFinal ? '✍️ Writing the LAST line…' : `✍️ Turn ${c.turn}: streamers are writing…`;
	if (c.phase === 'vote')
		return '🗳️ Chat, pick the next line!';
	const w = c.winner;
	if (!w || w.nobodyWrote)
		return '🦗 Nobody wrote anything!';
	if (w.noVotes)
		return `😴 No votes, so ${w.label} it is`;
	if (w.tie)
		return `🎲 Tie! The dice chose ${w.label}`;
	return `🏆 ${w.label} wins!`;
});
</script>

<style>
@import './themes.css';
</style>
