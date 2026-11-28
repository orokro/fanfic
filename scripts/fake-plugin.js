/*
	fake-plugin.js
	--------------

	Dev tool: pretends to be a Chat-Toys plugin so you can try Chat Toys
	mode without Chat-Toys running. Links to a room, posts a couple of chat
	prompts, and casts random votes (mixed casing / punctuation) during
	every vote.

	  node scripts/fake-plugin.js <code> <password> [channel] [playerName] [url]
*/

import { io } from 'socket.io-client';
import { C2S, S2C } from '../shared/protocol.js';

const [code, password, channel = 'fakechat', playerName = '', url = 'http://127.0.0.1:3070'] = process.argv.slice(2);
if (!code || !password) {
	console.log('usage: node scripts/fake-plugin.js <code> <password> [channel] [playerName] [url]');
	process.exit(1);
}

const socket = io(url, { transports: ['websocket'] });
const instanceId = `fake-${channel}`;
let votedTurn = null;

socket.on('connect', () => {
	socket.emit(C2S.PLUGIN_JOIN, { code, password, instanceId, channel, playerName }, (res) => {
		console.log('[fake-plugin] join:', res);
		if (!res.ok)
			process.exit(1);
		const prompts = ['A haunted vending machine falls in love', 'The last unicorn opens a tax office'];
		prompts.forEach((text, i) => setTimeout(() => socket.emit(C2S.PROMPT_ADD_CHAT, { text, author: `viewer${i + 1}` }, (r) => console.log('[fake-plugin] prompt:', r)), 300 * (i + 1)));
	});
});

socket.on(S2C.VIEW, (v) => {
	const ct = v.story?.ct;
	if (!ct || ct.phase !== 'vote' || votedTurn === ct.turn)
		return;
	votedTurn = ct.turn;
	const labels = ct.candidates.map((c) => c.label);
	const styles = [(l) => l.toLowerCase(), (l) => `${l}!`, (l) => `(${l.toLowerCase()})`, (l) => l];
	for (let i = 0; i < 12; i++) {
		setTimeout(() => {
			const l = labels[Math.floor(Math.random() * labels.length)];
			const choice = styles[i % styles.length](l);
			socket.emit(C2S.VOTE, { voter: `twitch:${channel}:${i}`, choice }, () => {});
		}, 250 + i * 180);
	}
});
