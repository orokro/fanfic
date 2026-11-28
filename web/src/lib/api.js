/*
	api.js
	------

	fetch() wrapper for the REST API. Always resolves to { ok, error, ... }:
	a dead server, a proxy error page or a non-JSON reply become a readable
	error instead of "Unexpected end of JSON input".
*/

/**
 * @param {string} url
 * @param {Object} [opts] - fetch options; `json` is sent as a JSON body
 * @returns {Promise<Object>}
 */
export async function api(url, opts = {}) {
	const init = { ...opts };
	if (opts.json !== undefined) {
		init.method = init.method || 'POST';
		init.headers = { 'content-type': 'application/json', ...(init.headers || {}) };
		init.body = JSON.stringify(opts.json);
		delete init.json;
	}

	let res;
	try {
		res = await fetch(url, init);
	}
	catch {
		return { ok: false, error: 'Can\'t reach the game server. Check your connection and try again.' };
	}

	try {
		const data = await res.json();
		if (!res.ok && data.ok === undefined)
			data.ok = false;
		return data;
	}
	catch {
		if (res.status >= 500)
			return { ok: false, error: `The game server isn't responding (error ${res.status}). It may be down or restarting.` };
		return { ok: false, error: `Unexpected reply from the server (error ${res.status}).` };
	}
}
