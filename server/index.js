/*
	index.js
	--------

	Fanfic Collab server entry point: `node server/index.js`, pm2 (see
	ecosystem.config.cjs) and `npm start` all run this. It always starts
	the server. (An "am I the main module?" check doesn't work under pm2,
	which launches scripts through its own wrapper.)

	The server itself lives in app.js.
*/

import { config } from './config.js';
import { startServer } from './app.js';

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
