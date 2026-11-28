/*
	story-entry.js
	--------------

	Entry for the plugin's "Story + Voting" widget bundle (src/story.js).
*/

import { createApp } from 'vue';
import StoryWidget from './StoryWidget.vue';
import '../../web/src/styles/fonts-latin.css';
import '../../web/src/styles/base.css';
import '../../web/src/widget/widget-page.css';

createApp(StoryWidget).mount('#app');
