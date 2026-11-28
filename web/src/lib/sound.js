/*
	sound.js
	--------

	Tiny synthesized sound effects (no audio files): a chime for "you're
	next" / "your turn", a paper swish for a handoff, a drumroll for the
	reveal. Off when the player mutes it (saved preference).
*/

import { ref } from 'vue';
import { getPref, setPref } from './storage.js';

/** Whether sounds are on (persisted). */
export const soundOn = ref(getPref('sound', true));

let ctx = null;


/**
 * Toggle sounds on/off.
 */
export function toggleSound() {
	soundOn.value = !soundOn.value;
	setPref('sound', soundOn.value);
}


/**
 * Lazily create the audio context (browsers need a user gesture first).
 *
 * @returns {AudioContext|null}
 */
function audio() {
	if (!soundOn.value)
		return null;
	try {
		ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
		if (ctx.state === 'suspended')
			ctx.resume();
		return ctx;
	}
	catch {
		return null;
	}
}


/**
 * Play one soft tone.
 *
 * @param {AudioContext} ac
 * @param {number} freq - Hz
 * @param {number} start - seconds from now
 * @param {number} dur - seconds
 * @param {string} [type='sine']
 * @param {number} [gain=0.15]
 */
function tone(ac, freq, start, dur, type = 'sine', gain = 0.15) {
	const osc = ac.createOscillator();
	const g = ac.createGain();
	osc.type = type;
	osc.frequency.value = freq;
	const t0 = ac.currentTime + start;
	g.gain.setValueAtTime(0, t0);
	g.gain.linearRampToValueAtTime(gain, t0 + 0.02);
	g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
	osc.connect(g).connect(ac.destination);
	osc.start(t0);
	osc.stop(t0 + dur + 0.05);
}


/** Two-note chime: "you're up soon". */
export function chimeNext() {
	const ac = audio();
	if (!ac)
		return;
	tone(ac, 660, 0, 0.35);
	tone(ac, 880, 0.15, 0.45);
}


/** Three rising notes: "your turn!" */
export function chimeTurn() {
	const ac = audio();
	if (!ac)
		return;
	tone(ac, 523, 0, 0.3, 'triangle');
	tone(ac, 659, 0.12, 0.3, 'triangle');
	tone(ac, 784, 0.24, 0.55, 'triangle');
}


/** Paper swish (filtered noise burst) for a handoff. */
export function swish() {
	const ac = audio();
	if (!ac)
		return;
	const len = Math.floor(ac.sampleRate * 0.25);
	const buf = ac.createBuffer(1, len, ac.sampleRate);
	const data = buf.getChannelData(0);
	for (let i = 0; i < len; i++)
		data[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
	const src = ac.createBufferSource();
	const filter = ac.createBiquadFilter();
	const g = ac.createGain();
	filter.type = 'bandpass';
	filter.frequency.value = 2400;
	g.gain.value = 0.25;
	src.buffer = buf;
	src.connect(filter).connect(g).connect(ac.destination);
	src.start();
}


/** Little fanfare for the reveal. */
export function fanfare() {
	const ac = audio();
	if (!ac)
		return;
	[523, 659, 784, 1047].forEach((f, i) => tone(ac, f, i * 0.11, 0.5, 'triangle', 0.12));
}
