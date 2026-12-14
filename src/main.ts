import { createRemoteJWKSet } from "jose";
import { createAccessTokenVerifier } from "./auth.ts";
import { loadConfig } from "./config.ts";
import { createApp } from "./server.ts";

const config = loadConfig(process.env);
const app = createApp({
	resource: config.resource,
	issuer: config.issuer,
	openRouterApiKey: config.openRouterApiKey,
	model: config.model,
	verifier: createAccessTokenVerifier({
		issuer: config.issuer,
		audience: config.resource,
		keys: createRemoteJWKSet(new URL(`${config.issuer}/jwks`)),
	}),
});

const server = Bun.serve({
	port: config.port,
	// MCP messages here are a URL and a question; anything near this is not one.
	maxRequestBodySize: 1024 * 1024,
	// Video calls can take minutes; Bun's default idle timeout (10 s) would cut them off.
	idleTimeout: 0,
	fetch: app,
});
console.log(`video-understand MCP server listening on :${server.port}, resource ${config.resource}`);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
	process.on(signal, () => {
		void server.stop().then(() => process.exit(0));
	});
}
