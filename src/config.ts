export const DEFAULT_MODEL = "~google/gemini-flash-latest";

export interface Config {
	/** The MCP resource URL, `<PUBLIC_URL>/mcp`: the access tokens' audience. */
	resource: string;
	/** The authorization server's issuer. */
	issuer: string;
	openRouterApiKey: string;
	/** OpenRouter model every call uses. */
	model: string;
	port: number;
}

/**
 * Read the configuration from the environment.
 *
 * @throws {Error} naming every missing or invalid variable
 */
export function loadConfig(env: Record<string, string | undefined>): Config {
	const problems: string[] = [];
	const required = (name: string): string => {
		const value = env[name]?.trim();
		if (!value) problems.push(`${name} is required`);
		return value ?? "";
	};
	const httpsUrl = (name: string): string => {
		const value = required(name).replace(/\/+$/, "");
		if (value && !isHttpsOrLocalhost(value)) problems.push(`${name} must be an https URL (or http on localhost)`);
		return value;
	};

	const publicUrl = httpsUrl("PUBLIC_URL");
	const issuer = httpsUrl("OAUTH_ISSUER");
	const openRouterApiKey = required("OPENROUTER_API_KEY");
	const model = env.VIDEO_MODEL?.trim() || DEFAULT_MODEL;
	const port = Number(env.PORT ?? 3000);
	if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push("PORT must be a TCP port number");

	if (problems.length > 0) throw new Error(`Invalid configuration: ${problems.join("; ")}`);
	return { resource: `${publicUrl}/mcp`, issuer, openRouterApiKey, model, port };
}

function isHttpsOrLocalhost(value: string): boolean {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname));
}
