/*
	backup.js
	---------

	`npm run backup`: online copy of the SQLite database to
	backups/fanfic-YYYY-MM-DD.db (safe while the server is running), keeping
	the newest 14. Put it in cron for a nightly backup (see README).
*/

import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from '../server/config.js';
import { Store } from '../server/db.js';

const KEEP = 14;
const dir = path.join(ROOT, 'backups');
fs.mkdirSync(dir, { recursive: true });

const stamp = new Date().toISOString().slice(0, 10);
const dest = path.join(dir, `fanfic-${stamp}.db`);

fs.rmSync(dest, { force: true }); // VACUUM INTO won't overwrite (re-running on the same day)
const store = new Store(config.dbPath);
store.backup(dest);
store.close();
console.log(`[backup] ${config.dbPath} -> ${dest}`);

const old = fs.readdirSync(dir).filter((f) => /^fanfic-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().reverse().slice(KEEP);
for (const f of old) {
	fs.rmSync(path.join(dir, f));
	console.log(`[backup] removed ${f}`);
}
