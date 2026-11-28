/*
	useCT.js
	--------

	Vue glue for plugin widgets: reactive refs fed by the Chat-Toys SDK
	(window.CT): the room view, live draft and link status the headless
	script writes to CT.state, the plugin settings, and command words.
*/

import { reactive } from 'vue';
import { syncClock } from '../../web/src/lib/clock.js';

/**
 * Subscribe to everything a widget needs.
 *
 * @returns {Object} reactive { view, draft, status, settings, words }
 */
export function useCT() {
	const ct = reactive({
		view: null,
		draft: null,
		status: null,
		settings: {},
		words: { sentence: 'sentence', prompt: 'prompt' },
	});

	/** Refresh command words (the streamer may have renamed them). */
	const readWords = () => {
		ct.words = {
			sentence: CT.commandWord('sentence', 'sentence'),
			prompt: CT.commandWord('prompt', 'prompt'),
		};
	};

	CT.onLoad(({ settings }) => {
		ct.settings = settings || {};
		readWords();
	});
	CT.onSettingsChange((s) => (ct.settings = s || {}));
	CT.onCommandsChange(readWords);

	CT.state.onChange('view', (v) => {
		if (v && v.serverNow)
			syncClock(v.serverNow);
		ct.view = v || null;
	});
	CT.state.onChange('draft', (d) => (ct.draft = d || null));
	CT.state.onChange('status', (s) => (ct.status = s || null));

	return ct;
}


/**
 * Status line to show (empty when linked and fine).
 *
 * @param {Object|null} status - { state, message }
 * @returns {string}
 */
export function statusText(status) {
	if (!status)
		return 'Waiting for the plugin to start…';
	if (status.state === 'linked')
		return '';
	return status.message || '';
}
