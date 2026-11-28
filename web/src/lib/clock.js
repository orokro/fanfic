/*
	clock.js
	--------

	Server-synced countdowns. Every view carries serverNow; we keep the
	offset between it and the local clock so timers read the same on every
	screen even when someone's PC clock is a minute off.
*/

import { ref, computed, onUnmounted } from 'vue';

/** Server time minus local time, ms. */
let offset = 0;

/** Ticks every 250 ms while any component is using the clock. */
const tick = ref(Date.now());
let interval = null;
let users = 0;


/**
 * Update the offset from a fresh view.
 *
 * @param {number} serverNow - epoch ms from the server
 */
export function syncClock(serverNow) {
	if (typeof serverNow === 'number')
		offset = serverNow - Date.now();
}


/**
 * Current server time estimate.
 *
 * @returns {number}
 */
export function serverNow() {
	return Date.now() + offset;
}


/**
 * Subscribe the calling component to the shared ticker (stops when it
 * unmounts). Returns the tick ref; read it inside a computed to re-run it.
 *
 * @returns {import('vue').Ref<number>}
 */
export function useTick() {
	users++;
	if (!interval)
		interval = setInterval(() => (tick.value = Date.now()), 250);
	onUnmounted(() => {
		users--;
		if (users <= 0 && interval) {
			clearInterval(interval);
			interval = null;
		}
	});
	return tick;
}


/**
 * Reactive time left until a server timestamp (null when there's no timer).
 *
 * @param {Function} endsAt - getter returning epoch ms or null
 * @returns {{ ms: import('vue').ComputedRef<number|null>, seconds: import('vue').ComputedRef<number|null> }}
 */
export function useCountdown(endsAt) {
	const t = useTick();
	const ms = computed(() => {
		t.value;
		const at = endsAt();
		return at ? Math.max(0, at - serverNow()) : null;
	});
	return {
		ms,
		seconds: computed(() => (ms.value == null ? null : Math.ceil(ms.value / 1000))),
	};
}


/**
 * True once a server timestamp is more than `ms` in the past.
 *
 * @param {Function} since - getter returning epoch ms (server time) or null
 * @param {number} ms
 * @returns {import('vue').ComputedRef<boolean>}
 */
export function useOlderThan(since, ms) {
	const t = useTick();
	return computed(() => {
		t.value;
		const at = since();
		return !!at && serverNow() - at > ms;
	});
}
