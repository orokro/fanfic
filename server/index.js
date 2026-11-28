/*
	index.js
	--------

	Fanfic Collab server entry point.

	  - Express: a tiny REST API (create room, story archive, health) plus
	    the built website from dist/.
	  - Socket.IO: everything live (see sockets.js).
	  - SQLite: room snapshots + finished stories (see db.js).

	Runs as one process under pm2 behind Apache (see README.md). Rooms are
	in memory, so don't run more than one instance.
*/

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';

import { config } from './config.js';
import { Store } from './db.js';
import { RoomManager } from './rooms/RoomManager.js';
import { RoomError } from './rooms/Room.js';
import { SocketHub } from './sockets.js';

/** Sweep idle rooms / old stories every hour. */
const SWEEP_INTERVAL = 60 * 60 * 1000;


/**
 * Build and start the server.
 *
 * @param {Object} [overrides] - config overrides (tests use port 0 + ':memory:')
 * @returns {Promise<{ server: http.Server, io: Server, hub: SocketHub, store: Store, port: number, close: Function }>}
 */
export async function startServer(overrides = {}) {
	const cfg = { ...config, ...overrides };
	const store = new Store(cfg.dbPath);
	const app = express();
	const server = http.createServer(app);

	// Plugin sockets come from a sandboxed iframe (Origin: null) and nothing
	// relies on cookies, so any origin may connect.
	const io = new Server(server, {
		cors: { origin: '*' },
		maxHttpBufferSize: 64 * 1024,
		pingInterval: 20000,
		pingTimeout: 20000,
	});

	const hub = new SocketHub(io, (hooks) => new RoomManager(store, { config: cfg, ...hooks }));
	const manager = hub.manager;

	app.set('trust proxy', 'loopback');
	app.disable('x-powered-by');
	app.use(express.json({ limit: '16kb' }));

	mountApi(app, manager, store, cfg);
	mountStatic(app, cfg);

	// housekeeping
	const sweep = () => {
		try {
			const r = manager.sweep((code) => hub.hasSockets(code));
			if (r.unloaded || r.deleted || r.stories)
				console.log(`[sweep] unloaded ${r.unloaded}, deleted ${r.deleted} rooms, ${r.stories} stories`);
		}
		catch (e) {
			console.error('[sweep] failed:', e);
		}
	};
	const sweepTimer = setInterval(sweep, SWEEP_INTERVAL);
	sweepTimer.unref();

	await new Promise((resolve) => server.listen(cfg.port, cfg.host, resolve));
	const port = server.address().port;

	/**
	 * Flush everything to disk and stop.
	 * @returns {Promise<void>}
	 */
	const close = async () => {
		clearInterval(sweepTimer);
		manager.flushAll();
		for (const room of manager.rooms.values())
			room.dispose();
		io.close();
		await new Promise((resolve) => server.close(() => resolve()));
		store.close();
	};

	return { server, io, hub, store, port, close };
}


/**
 * REST routes under /api.
 *
 * @param {express.Express} app
 * @param {RoomManager} manager
 * @param {Store} store
 * @param {Object} cfg
 */
function mountApi(app, manager, store, cfg) {
	const createLog = new Map(); // ip -> [timestamps]

	app.get('/api/health', (req, res) => {
		res.json({ ok: true, rooms: manager.rooms.size, uptime: Math.round(process.uptime()) });
	});

	// create a room; the creator becomes host
	app.post('/api/rooms', (req, res) => {
		const now = Date.now();
		const ip = req.ip || 'unknown';
		const recent = (createLog.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
		if (recent.length >= cfg.roomCreateLimit) {
			res.status(429).json({ ok: false, error: 'You\'ve made a lot of rooms recently. Try again in a few minutes.' });
			return;
		}
		recent.push(now);
		createLog.set(ip, recent);

		const hostName = String(req.body?.hostName ?? '').trim();
		if (!hostName) {
			res.status(400).json({ ok: false, error: 'Pick a display name first.' });
			return;
		}

		const { room, player, token } = manager.create(hostName);
		res.json({ ok: true, code: room.code, playerId: player.id, token });
	});

	// does a room exist? (for the join form)
	app.get('/api/rooms/:code', (req, res) => {
		res.json({ ok: true, exists: manager.exists(req.params.code) });
	});

	// a finished story, for /s/:slug
	app.get('/api/stories/:slug', (req, res) => {
		const slug = String(req.params.slug).replace(/[^A-Za-z0-9]/g, '').slice(0, 20);
		const story = store.loadStory(slug);
		if (!story) {
			res.status(404).json({ ok: false, error: 'That story has expired or never existed.' });
			return;
		}
		res.json({ ok: true, story });
	});

	app.use('/api', (req, res) => res.status(404).json({ ok: false, error: 'Not found.' }));

	// eslint-disable-next-line no-unused-vars
	app.use('/api', (err, req, res, next) => {
		console.error('[api]', err);
		res.status(500).json({ ok: false, error: err instanceof RoomError ? err.message : 'Server error.' });
	});
}


/**
 * Serve the built website. /w/* is the OBS widget page; everything else
 * falls back to the main single-page app.
 *
 * @param {express.Express} app
 * @param {Object} cfg
 */
function mountStatic(app, cfg) {
	const indexFile = path.join(cfg.distDir, 'index.html');
	const widgetFile = path.join(cfg.distDir, 'widget.html');

	if (!fs.existsSync(indexFile)) {
		console.warn(`[static] ${indexFile} not found. Run "npm run build" (or use "npm run dev").`);
		app.get('/', (req, res) => res.type('text').send('Fanfic server is running. Build the website with "npm run build".'));
		return;
	}

	app.use('/assets', express.static(path.join(cfg.distDir, 'assets'), { immutable: true, maxAge: '1y' }));
	app.use(express.static(cfg.distDir, { index: false, maxAge: '1h' }));

	// A missing file (anything with an extension, e.g. the plugin zip before
	// it's been built) is a real 404. Falling back to index.html here would
	// hand people the home page saved as "fanfic-chattoys.zip".
	app.get(/\.[A-Za-z0-9]{1,8}$/, (req, res) => {
		const hint = req.path.startsWith('/downloads/') ? ' The plugin zip hasn\'t been built yet: run "npm run build".' : '';
		res.status(404).type('text').send(`Not found: ${req.path}.${hint}`);
	});

	app.get(/^\/w\/.*/, (req, res) => res.sendFile(widgetFile));
	app.get(/^\/(?!api\/|socket\.io\/).*/, (req, res) => res.sendFile(indexFile));
}


// ---- run when executed directly ----
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
	const app = await startServer();
	console.log(`[fanfic] listening on http://${config.host}:${app.port} (public: ${config.publicUrl})`);

	let closing = false;
	const shutdown = async (sig) => {
		if (closing)
			return;
		closing = true;
		console.log(`[fanfic] ${sig}: saving rooms and shutting down`);
		try {
			await app.close();
		}
		finally {
			process.exit(0);
		}
	};
	process.on('SIGINT', () => shutdown('SIGINT'));
	process.on('SIGTERM', () => shutdown('SIGTERM'));
}
