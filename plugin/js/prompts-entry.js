/*
	prompts-entry.js
	----------------

	Entry for the plugin's "Prompt Board" widget bundle (src/prompts.js).
*/

import { createApp } from 'vue';
import PromptBoard from './PromptBoard.vue';
import '../../web/src/styles/fonts-latin.css';
import '../../web/src/styles/base.css';
import '../../web/src/widget/widget-page.css';

createApp(PromptBoard).mount('#app');
