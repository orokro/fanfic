<!--
	StoryScroll.vue
	---------------

	The story as a notebook page: the prompt as a heading, then one line per
	sentence with its author's colour and name. Used by the reveal, the
	archive page, the OBS widget and the Chat-Toys plugin widget.

	Options:
	  maxLines   only show the newest N lines (widget); older ones fade out
	  ghost      live-typing line { author, text } shown faintly at the end
	  reveal     animate lines in one at a time with a typewriter effect;
	             emits 'done' when the last line has finished
	  autoScroll keep the newest line in view
-->
<template>
	<div ref="scroller" class="story-scroll" :class="{ compact }">
		<div v-if="prompt && showPrompt" class="prompt">
			<span class="prompt-label">{{ promptLabel }}</span>
			<p class="prompt-text">{{ prompt.text }}</p>
			<span v-if="prompt.author && showPromptAuthor" class="prompt-by">
				suggested by {{ prompt.author }}<template v-if="prompt.channel"> in {{ prompt.channel }}'s chat</template>
			</span>
		</div>

		<TransitionGroup name="line" tag="ol" class="lines">
			<li
				v-for="(line, i) in shownLines"
				:key="line.idx ?? i"
				class="line"
				:style="{ '--c': line.color }"
			>
				<span v-if="showAuthors" class="who">
					<span class="emoji">{{ line.emoji }}</span>
					<span class="name">{{ line.name }}</span>
					<span v-if="starPlayerId && line.playerId === starPlayerId" class="star" title="your streamer">★</span>
					<span v-if="line.label" class="vote-chip">{{ line.label }} · {{ line.votes }} {{ line.votes === 1 ? 'vote' : 'votes' }}</span>
				</span>
				<span class="text">{{ textFor(line, i) }}<span v-if="isTyping(i)" class="caret">|</span></span>
			</li>
			<li v-if="ghost && ghost.author" key="__ghost" class="line ghost" :style="{ '--c': ghost.author.color }">
				<span v-if="showAuthors" class="who">
					<span class="emoji">{{ ghost.author.emoji }}</span>
					<span class="name">{{ ghost.author.name }}</span>
					<span class="writing">writing…</span>
				</span>
				<span class="text">{{ ghost.text }}<span class="caret">|</span></span>
			</li>
		</TransitionGroup>

		<p v-if="!lines.length && !ghost && emptyText" class="empty">{{ emptyText }}</p>
	</div>
</template>

<script setup>
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';

const props = defineProps({
	/** @type {{ text: string, author?: string, channel?: string }} */
	prompt: { type: Object, default: null },
	/** Story lines from the server. */
	lines: { type: Array, default: () => [] },
	showPrompt: { type: Boolean, default: true },
	showPromptAuthor: { type: Boolean, default: true },
	promptLabel: { type: String, default: 'The prompt' },
	showAuthors: { type: Boolean, default: true },
	/** Only show the last N lines (0 = all). */
	maxLines: { type: Number, default: 0 },
	/** Live-typing line: { author: { name, emoji, color }, text }. */
	ghost: { type: Object, default: null },
	/** Typewriter reveal, one line at a time. */
	reveal: { type: Boolean, default: false },
	/** ms per character during the reveal. */
	revealSpeed: { type: Number, default: 28 },
	autoScroll: { type: Boolean, default: true },
	compact: { type: Boolean, default: false },
	emptyText: { type: String, default: '' },
	/** Star lines by this player ("your streamer", plugin widget). */
	starPlayerId: { type: String, default: null },
});

const emit = defineEmits(['done', 'line']);
const scroller = ref(null);


// ---- typewriter reveal ----
const revealIndex = ref(props.reveal ? 0 : Infinity);
const revealChars = ref(0);
let revealTimer = null;

/**
 * Advance the typewriter by one character (or to the next line).
 */
function stepReveal() {
	const line = props.lines[revealIndex.value];
	if (!line) {
		revealTimer = null;
		revealIndex.value = Infinity;
		emit('done');
		return;
	}
	if (revealChars.value < line.text.length) {
		revealChars.value += 1;
		revealTimer = setTimeout(stepReveal, props.revealSpeed);
		return;
	}
	emit('line', revealIndex.value);
	revealIndex.value++;
	revealChars.value = 0;
	scrollToEnd();
	revealTimer = setTimeout(stepReveal, 650);
}

watch(() => props.reveal, (on) => {
	clearTimeout(revealTimer);
	if (on) {
		revealIndex.value = 0;
		revealChars.value = 0;
		revealTimer = setTimeout(stepReveal, 900);
	}
	else
		revealIndex.value = Infinity;
}, { immediate: true });

onUnmounted(() => clearTimeout(revealTimer));

/**
 * Skip straight to the end of the reveal.
 */
function finishReveal() {
	clearTimeout(revealTimer);
	revealIndex.value = Infinity;
	emit('done');
	scrollToEnd();
}

defineExpose({ finishReveal });


const shownLines = computed(() => {
	let list = props.lines;
	if (props.reveal && revealIndex.value !== Infinity)
		list = list.slice(0, revealIndex.value + 1);
	if (props.maxLines > 0)
		list = list.slice(-props.maxLines);
	return list;
});

/**
 * Text to show for a line (partial while it's being typed out).
 *
 * @param {Object} line
 * @param {number} i - index within shownLines
 * @returns {string}
 */
function textFor(line, i) {
	if (isTyping(i))
		return line.text.slice(0, revealChars.value);
	return line.text;
}

/**
 * @param {number} i - index within shownLines
 * @returns {boolean} whether this line is mid-typewriter
 */
function isTyping(i) {
	if (!props.reveal || revealIndex.value === Infinity)
		return false;
	return shownLines.value[i] === props.lines[revealIndex.value];
}


// ---- keep the newest line in view ----
/**
 * Scroll to the bottom on the next frame.
 */
function scrollToEnd() {
	if (!props.autoScroll)
		return;
	nextTick(() => {
		const el = scroller.value;
		if (el)
			el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
	});
}

watch(() => [props.lines.length, props.ghost?.text], scrollToEnd);
</script>

<style scoped>
.story-scroll {
	overflow-y: auto;
	scrollbar-width: thin;
	--line-size: 1.15rem;
}

.prompt {
	margin-bottom: 1.1rem;
	padding-bottom: 0.8rem;
	border-bottom: 3px dashed rgba(0, 0, 0, 0.15);
}

.prompt-label {
	font-family: var(--font-display);
	font-weight: 700;
	text-transform: uppercase;
	letter-spacing: 0.12em;
	font-size: 0.75rem;
	color: var(--accent);
}

.prompt-text {
	font-family: var(--font-display);
	font-weight: 700;
	font-size: 1.5rem;
	line-height: 1.2;
	margin: 0.15em 0 0.2em;
}

.prompt-by {
	font-size: 0.85rem;
	color: var(--ink-soft);
}

.lines {
	list-style: none;
	margin: 0;
	padding: 0;
}

.line {
	position: relative;
	padding: 0.35rem 0 0.55rem 0.9rem;
	border-left: 5px solid var(--c);
	margin-bottom: 0.45rem;
}

.who {
	display: flex;
	align-items: center;
	gap: 0.35em;
	font-size: 0.78rem;
	font-weight: 800;
	color: var(--c);
	text-transform: uppercase;
	letter-spacing: 0.05em;
	filter: brightness(0.85);
}

.emoji {
	font-size: 1rem;
}

.star {
	color: var(--yellow);
	font-size: 1.05em;
	filter: drop-shadow(0 0 2px rgba(0, 0, 0, 0.35));
}

.vote-chip {
	font-size: 0.7rem;
	color: var(--ink-soft);
	border: 1.5px solid currentColor;
	border-radius: 999px;
	padding: 0 0.5em;
	text-transform: none;
	letter-spacing: 0;
}

.writing {
	text-transform: none;
	letter-spacing: 0;
	font-weight: 700;
	color: var(--ink-soft);
	font-style: italic;
}

.text {
	display: block;
	font-size: var(--line-size);
	line-height: 1.45;
	overflow-wrap: anywhere;
}

.ghost .text {
	opacity: 0.55;
	font-style: italic;
}

.caret {
	display: inline-block;
	margin-left: 1px;
	animation: blink 0.9s steps(1) infinite;
	color: var(--c);
	font-weight: 800;
}

@keyframes blink {
	50% { opacity: 0; }
}

.empty {
	color: var(--ink-faint);
	font-style: italic;
}

.compact .prompt-text { font-size: 1.2rem; }
.compact .line { padding-top: 0.2rem; padding-bottom: 0.35rem; }

/* new lines slide in */
.line-enter-active { transition: all 0.5s cubic-bezier(0.2, 0.9, 0.3, 1.2); }
.line-enter-from { opacity: 0; transform: translateX(-24px) rotate(-1deg); }
.line-leave-active { transition: all 0.4s ease; position: absolute; }
.line-leave-to { opacity: 0; transform: translateY(-12px); }
</style>
