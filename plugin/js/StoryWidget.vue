<!--
	StoryWidget.vue
	---------------

	Plugin "Story + Voting" widget: the website widget's WidgetStage, fed
	from CT.state, plus the plugin extras (real command words, a star on
	your own streamer's lines).
-->
<template>
	<WidgetStage :view="ct.view" :draft="ct.draft" :status="statusText(ct.status)" :options="options" />
</template>

<script setup>
import { computed } from 'vue';
import WidgetStage from '../../web/src/widget/WidgetStage.vue';
import { useCT, statusText } from './useCT.js';

const ct = useCT();

const options = computed(() => ({
	theme: ct.settings.widgetTheme || 'notebook',
	scale: Math.min(2, Math.max(0.5, Number(ct.settings.widgetScale) || 1)),
	lines: Math.max(0, Math.round(Number(ct.settings.widgetLines) || 0)),
	bg: !!ct.settings.widgetSolid,
	scores: ct.settings.showScores !== false,
	voteCommand: `!${ct.words.sentence}`,
	promptCommand: ct.settings.allowPrompts !== false ? `!${ct.words.prompt}` : '',
	starPlayerId: ct.view?.link?.playerId || null,
}));
</script>
