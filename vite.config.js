/*
	vite.config.js
	--------------

	Builds the website (web/index.html) and the OBS widget page
	(web/widget.html) into dist/. In dev, Vite serves both and proxies the
	API and sockets to the Node server on :3070 (see scripts/dev.js).
*/

import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const API = `http://127.0.0.1:${process.env.PORT || 3070}`;


/**
 * Dev-only: send /w/* to the widget page and the app's other routes to the
 * main page, like Express does in production.
 *
 * @returns {import('vite').Plugin}
 */
function pageRoutes() {
	return {
		name: 'fanfic-page-routes',
		configureServer(server) {
			server.middlewares.use((req, res, next) => {
				const url = req.url || '';

				// the plugin zip lives in dist/downloads (npm run build:plugin);
				// serve it, or say plainly that it isn't built - never the SPA page
				if (url.startsWith('/downloads/')) {
					const file = path.join(ROOT, 'dist/downloads', path.basename(url.split('?')[0]));
					if (fs.existsSync(file)) {
						res.setHeader('Content-Type', 'application/zip');
						fs.createReadStream(file).pipe(res);
					}
					else {
						res.statusCode = 404;
						res.setHeader('Content-Type', 'text/plain');
						res.end('The plugin zip hasn\'t been built yet. Run "npm run build:plugin", then download again.');
					}
					return;
				}

				if (/^\/w\/[^.]*$/.test(url.split('?')[0]))
					req.url = '/widget.html';
				else if (/^\/(r|s)\/[^.]*$/.test(url.split('?')[0]))
					req.url = '/index.html';
				next();
			});
		},
	};
}


export default defineConfig({
	root: path.join(ROOT, 'web'),
	publicDir: path.join(ROOT, 'web/public'),
	plugins: [vue(), pageRoutes()],
	resolve: {
		alias: {
			'@shared': path.join(ROOT, 'shared'),
			'@': path.join(ROOT, 'web/src'),
		},
	},
	server: {
		port: 5173,
		fs: { allow: [ROOT] },
		proxy: {
			'/api': API,
			'/socket.io': { target: API, ws: true },
		},
	},
	build: {
		outDir: path.join(ROOT, 'dist'),
		emptyOutDir: true,
		rollupOptions: {
			input: {
				index: path.join(ROOT, 'web/index.html'),
				widget: path.join(ROOT, 'web/widget.html'),
			},
		},
	},
});
