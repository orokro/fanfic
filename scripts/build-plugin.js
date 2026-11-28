/*
	build-plugin.js
	---------------

	Builds the Chat-Toys plugin zip. Runs after `vite build` (npm run build)
	so it can write into dist/downloads/:

	  dist/downloads/fanfic-<version>.zip   versioned
	  dist/downloads/fanfic-chattoys.zip    stable link used by the website

	Each piece is bundled into one self-contained IIFE file (no CDN, no
	imports, fonts inlined as data URLs) because plugin pages run in a
	sandboxed, opaque-origin iframe:

	  src/headless.js   plugin/js/headless.js + socket.io-client
	  src/story.js/.css plugin/js/StoryWidget.vue + the website's WidgetStage
	  src/prompts.js/.css plugin/js/PromptBoard.vue

	Also leaves the unzipped plugin in plugin-dist/ for inspection.
*/

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import vue from '@vitejs/plugin-vue';
import { ZipArchive } from 'archiver';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN = path.join(ROOT, 'plugin');
const OUT = path.join(ROOT, 'plugin-dist');
const DOWNLOADS = path.join(ROOT, 'dist', 'downloads');

const BUNDLES = [
	{ name: 'headless', entry: 'plugin/js/headless.js', global: 'FanficHeadless' },
	{ name: 'story', entry: 'plugin/js/story-entry.js', global: 'FanficStory' },
	{ name: 'prompts', entry: 'plugin/js/prompts-entry.js', global: 'FanficPrompts' },
];


/**
 * Bundle one entry into OUT/src/<name>.js (+ <name>.css).
 *
 * @param {Object} b - { name, entry, global }
 * @returns {Promise<void>}
 */
async function bundle(b) {
	await build({
		configFile: false,
		logLevel: 'warn',
		root: ROOT,
		plugins: [vue()],
		resolve: { alias: { '@shared': path.join(ROOT, 'shared') } },
		define: { 'process.env.NODE_ENV': '"production"' },
		build: {
			outDir: path.join(OUT, 'src'),
			emptyOutDir: false,
			assetsInlineLimit: 10_000_000,
			minify: true,
			lib: {
				entry: path.join(ROOT, b.entry),
				formats: ['iife'],
				name: b.global,
				fileName: () => `${b.name}.js`,
				cssFileName: b.name,
			},
		},
	});
}


/**
 * Zip a folder's contents (files at the zip root, like the sample plugins).
 *
 * @param {string} dir
 * @param {string} dest
 * @returns {Promise<void>}
 */
function zipDir(dir, dest) {
	return new Promise((resolve, reject) => {
		const out = fs.createWriteStream(dest);
		const zip = new ZipArchive({ zlib: { level: 9 } });
		out.on('close', resolve);
		zip.on('error', reject);
		zip.pipe(out);
		zip.directory(dir, false);
		zip.finalize();
	});
}


/**
 * Build everything.
 */
async function main() {
	const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'manifest.json'), 'utf8'));

	fs.rmSync(OUT, { recursive: true, force: true });
	fs.mkdirSync(path.join(OUT, 'src'), { recursive: true });

	for (const b of BUNDLES)
		await bundle(b);

	for (const f of fs.readdirSync(path.join(PLUGIN, 'html')))
		fs.copyFileSync(path.join(PLUGIN, 'html', f), path.join(OUT, 'src', f));
	fs.copyFileSync(path.join(PLUGIN, 'manifest.json'), path.join(OUT, 'manifest.json'));
	fs.copyFileSync(path.join(PLUGIN, 'icon.png'), path.join(OUT, 'icon.png'));

	// sanity: every widget / headless entry exists
	const entries = [manifest.headless?.entry, ...manifest.widgets.map((w) => w.entry)].filter(Boolean);
	for (const e of entries)
		if (!fs.existsSync(path.join(OUT, e)))
			throw new Error(`manifest entry ${e} was not built`);

	fs.mkdirSync(DOWNLOADS, { recursive: true });
	const versioned = path.join(DOWNLOADS, `fanfic-${manifest.version}.zip`);
	await zipDir(OUT, versioned);
	fs.copyFileSync(versioned, path.join(DOWNLOADS, 'fanfic-chattoys.zip'));

	const kb = Math.round(fs.statSync(versioned).size / 1024);
	console.log(`[build-plugin] fanfic ${manifest.version} -> dist/downloads/fanfic-${manifest.version}.zip (${kb} KB)`);
}

main().catch((e) => {
	console.error('[build-plugin] failed:', e);
	process.exit(1);
});
