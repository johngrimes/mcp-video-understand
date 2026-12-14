/**
 * Canonical `https://www.youtube.com/watch?v=<id>` URL for any YouTube link form (watch, shorts,
 * youtu.be, live, embed, music, mobile, youtube-nocookie), else undefined.
 */
export function youtubeWatchUrl(source: string): string | undefined {
	let url: URL;
	try {
		url = new URL(source.trim());
	} catch {
		return undefined;
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
	const host = url.hostname.replace(/^(www|m|music)\./, "");
	let id: string | null | undefined;
	if (host === "youtu.be") {
		id = url.pathname.split("/")[1];
	} else if (host === "youtube.com" || host === "youtube-nocookie.com") {
		const [, kind = "", rest] = url.pathname.split("/");
		id = kind === "watch" ? url.searchParams.get("v") : ["shorts", "live", "embed", "v"].includes(kind) ? rest : null;
	}
	// Video IDs are always 11 characters. Anything else is a broken link, and AI Studio reads
	// YouTube's "video unavailable" page instead of refusing it: hundreds of thousands of tokens.
	return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : undefined;
}
