/*
	dev.js
	------

	`npm run dev`: runs the Node server (restarting on changes) and the Vite
	dev server side by side. Open http://localhost:5173.
*/

import { spawn } from 'node:child_process';

const procs = [
	spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--watch', 'server/index.js'], { stdio: 'inherit', env: { ...process.env, HOST: '127.0.0.1' } }),
	spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite'], { stdio: 'inherit', shell: process.platform === 'win32' }),
];

/**
 * Stop both processes.
 */
function stopAll() {
	for (const p of procs)
		p.kill();
	process.exit(0);
}

process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);
for (const p of procs)
	p.on('exit', (code) => {
		if (code)
			stopAll();
	});
