/*
	plugin-harness.js
	-----------------

	Dev tool: run the built Chat-Toys plugin (plugin-dist/) in a normal
	browser with a stand-in for the Chat-Toys SDK, so you can test it
	against a fanfic server without Chat-Toys.

	  npm run build           (or: node scripts/build-plugin.js)
	  node scripts/plugin-harness.js [port=3072]
	  open http://localhost:3072/?code=ABCDE&pw=taco-otter-42&server=http://localhost:3070

	The page loads headless.html (hidden), story.html and prompts.html in
	iframes. Each gets a fake window.CT from the parent page that shares
	CT.state between them, shows chat.send output in a log, and has buttons
	to send !sentence / !prompt / plain chat as a viewer.
*/

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'plugin-dist');
const port = parseInt(process.argv[2], 10) || 3072;

if (!fs.existsSync(path.join(DIST, 'manifest.json'))) {
	console.error('plugin-dist/ not found. Run "node scripts/build-plugin.js" first.');
	process.exit(1);
}

const app = express();

// plugin pages: inject the fake SDK hookup where Chat-Toys injects ct-api.js
app.get('/src/:file', (req, res, next) => {
	const file = path.join(DIST, 'src', path.basename(req.params.file));
	if (!file.endsWith('.html') || !fs.existsSync(file))
		return next();
	const name = path.basename(file, '.html');
	const html = fs.readFileSync(file, 'utf8')
		.replace(/<head[^>]*>/i, (m) => `${m}\n\t<script>window.CT = parent.makeCT(${JSON.stringify(name)});</script>`);
	res.type('html').send(html);
});
app.use(express.static(DIST));

app.get('/', (req, res) => res.type('html').send(HARNESS_PAGE));

app.listen(port, () => console.log(`[plugin-harness] http://localhost:${port}/?code=ABCDE&pw=PASSWORD&server=http://localhost:3070`));


const HARNESS_PAGE = /* html */ `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Fanfic plugin harness</title>
<style>
	body { font-family: system-ui, sans-serif; margin: 0; display: grid; grid-template-columns: 360px 1fr; height: 100vh; background: #555 repeating-conic-gradient(#5d5d5d 0 25%, #555 0 50%) 0 0 / 24px 24px; }
	#side { background: #f4f4f4; padding: 12px; overflow: auto; font-size: 13px; }
	#side h2 { font-size: 15px; margin: 14px 0 6px; }
	#side input { width: 100%; box-sizing: border-box; margin-bottom: 6px; padding: 4px; }
	#side button { margin: 2px 2px 2px 0; }
	#log { font-family: ui-monospace, monospace; font-size: 11px; background: #222; color: #9f9; padding: 6px; height: 260px; overflow: auto; white-space: pre-wrap; }
	#frames { position: relative; padding: 12px; display: flex; gap: 12px; align-items: flex-start; }
	iframe { border: 1px dashed #aaa; background: transparent; }
	#headless { display: none; }
</style>
</head>
<body>
<div id="side">
	<h2>Plugin settings</h2>
	<label>Room code <input id="s-roomCode"></label>
	<label>Password <input id="s-roomPassword"></label>
	<label>Channel name <input id="s-channelName" value="harness"></label>
	<label>Your name in the room <input id="s-playerName"></label>
	<label>Server <input id="s-serverUrl"></label>
	<label>Widget theme <input id="s-widgetTheme" value="notebook"></label>
	<button id="apply">Apply settings</button>
	<button id="reconnect">Action: Reconnect</button>

	<h2>Be chat</h2>
	<label>Viewer name <input id="viewer" value="viewer1"></label>
	<button data-vote="A">!sentence a</button><button data-vote="B">!sentence B!</button><button data-vote="C">!sentence (c)</button>
	<button id="randvotes">20 random votes</button>
	<br><button data-bare="b">chat: "b"</button><button data-bare="A!">chat: "A!"</button>
	<label>Prompt <input id="prompt" value="A ghost runs for mayor"></label>
	<button id="sendprompt">!prompt</button>

	<h2>Log</h2>
	<div id="log"></div>
</div>
<div id="frames">
	<iframe id="headless" src="/src/headless.html"></iframe>
	<iframe id="story" src="/src/story.html" width="620" height="640"></iframe>
	<iframe id="prompts" src="/src/prompts.html" width="520" height="380"></iframe>
</div>
<script>
	const q = new URLSearchParams(location.search);
	const settings = {
		roomCode: q.get('code') || '', roomPassword: q.get('pw') || '', channelName: q.get('channel') || 'harness',
		playerName: q.get('player') || '', serverUrl: q.get('server') || location.origin.replace(/:\\d+$/, ':3070'),
		allowPrompts: true, announceInChat: true, widgetTheme: q.get('theme') || 'notebook', widgetScale: 1,
		widgetLines: 0, widgetSolid: false, showScores: true,
	};
	for (const k of ['roomCode', 'roomPassword', 'channelName', 'playerName', 'serverUrl', 'widgetTheme'])
		document.getElementById('s-' + k).value = settings[k];

	const logEl = document.getElementById('log');
	const log = (who, text) => {
		logEl.textContent += '[' + who + '] ' + text + '\\n';
		logEl.scrollTop = logEl.scrollHeight;
		(window.__log = window.__log || []).push({ who, text });
	};

	const bus = { state: {}, subs: {}, settingsCbs: [], cmd: [], chat: [], actions: [] };
	const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

	/** Fake Chat-Toys SDK for one plugin page. */
	window.makeCT = (name) => ({
		info: { slug: 'fanfic', id: 'business.reallyserious.fanfic' },
		apiVersion: 3,
		commands: {},
		onLoad(cb) { setTimeout(() => cb({ settings: clone(settings), info: this.info, obsLive: false }), 0); },
		onSettingsChange(cb) { bus.settingsCbs.push(cb); },
		state: {
			get: (k) => Promise.resolve(clone(bus.state[k])),
			set: (k, v) => { bus.state[k] = clone(v); (bus.subs[k] || []).forEach((f) => f(clone(v))); return Promise.resolve(); },
			onChange: (k, cb) => { (bus.subs[k] = bus.subs[k] || []).push(cb); cb(clone(bus.state[k])); return () => {}; },
		},
		onCommand(cb) { bus.cmd.push(cb); },
		onChat(cb) { bus.chat.push(cb); },
		chat: { send: (t) => { log('chat.send', t); return Promise.resolve(); } },
		commandWord: (k, f) => k,
		onCommandsChange() {},
		onAction(k, cb) { bus.actions.push({ k, cb }); },
		log: (...a) => log(name, a.join(' ')),
	});

	/** Send a command as a viewer; resolves 'accepted' or the reject reason. */
	window.fireCommand = (key, viewer, params) => new Promise((resolve) => {
		const user = { id: 'id-' + viewer, displayName: viewer, avatar: null };
		for (const cb of bus.cmd)
			cb({ command: 'fanfic__' + key, user, params,
				accept: () => { log('cmd', '!' + key + ' ' + JSON.stringify(params) + ' -> accepted'); resolve('accepted'); },
				reject: (r) => { log('cmd', '!' + key + ' ' + JSON.stringify(params) + ' -> rejected: ' + r); resolve(r); } });
	});

	/** Send a plain chat message as a viewer. */
	window.fireChat = (viewer, text) => {
		for (const cb of bus.chat)
			cb({ id: Math.random(), user: viewer, userId: 'id-' + viewer, text, platform: 'twitch' });
	};

	const viewer = () => document.getElementById('viewer').value;
	document.querySelectorAll('[data-vote]').forEach((b) => b.onclick = () => fireCommand('sentence', viewer(), { choice: b.textContent.split(' ')[1] }));
	document.querySelectorAll('[data-bare]').forEach((b) => b.onclick = () => fireChat(viewer(), b.dataset.bare));
	document.getElementById('randvotes').onclick = () => {
		for (let i = 0; i < 20; i++)
			fireCommand('sentence', 'bot' + i, { choice: 'abc'[Math.floor(Math.random() * 3)] });
	};
	document.getElementById('sendprompt').onclick = () => fireCommand('prompt', viewer(), { text: document.getElementById('prompt').value });
	document.getElementById('apply').onclick = () => {
		for (const k of ['roomCode', 'roomPassword', 'channelName', 'playerName', 'serverUrl', 'widgetTheme'])
			settings[k] = document.getElementById('s-' + k).value;
		bus.settingsCbs.forEach((f) => f(clone(settings)));
	};
	document.getElementById('reconnect').onclick = () => bus.actions.filter((a) => a.k === 'reconnect').forEach((a) => a.cb({ action: 'reconnect', at: Date.now() }));
</script>
</body>
</html>`;
