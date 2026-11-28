/*
	ecosystem.config.cjs
	--------------------

	pm2 config. ONE instance only: live rooms are kept in memory.

	  pm2 start ecosystem.config.cjs
	  pm2 save
	  pm2 reload ecosystem.config.cjs --update-env   (npm run deploy does this)
*/

module.exports = {
	apps: [
		{
			name: 'fanfic',
			script: 'server/index.js',
			node_args: '--disable-warning=ExperimentalWarning',
			cwd: __dirname,
			instances: 1,
			exec_mode: 'fork',
			max_memory_restart: '300M',
			kill_timeout: 5000,
			env: {
				NODE_ENV: 'production',
			},
		},
	],
};
