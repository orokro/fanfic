/*
	copy.js
	-------

	Copy text to the clipboard, with a fallback for browsers (or plain-http
	dev servers) without the async clipboard API.
*/

/**
 * @param {string} text
 * @returns {Promise<boolean>} whether it worked
 */
export async function copyText(text) {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	}
	catch {
		try {
			const ta = document.createElement('textarea');
			ta.value = text;
			ta.style.position = 'fixed';
			ta.style.opacity = '0';
			document.body.appendChild(ta);
			ta.select();
			const ok = document.execCommand('copy');
			ta.remove();
			return ok;
		}
		catch {
			return false;
		}
	}
}
