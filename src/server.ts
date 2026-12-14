/**
 * HTTP surface:
 *
 * - `/mcp`: the MCP endpoint (Streamable HTTP, stateless), behind a bearer gate. A request
 *   without a valid token gets 401 with an RFC 9728 `WWW-Authenticate` challenge naming the
 *   protected resource metadata; a token without the `video` scope gets 403 `insufficient_scope`.
 * - `/.well-known/oauth-protected-resource[/mcp]`: RFC 9728 metadata naming the authorization
 *   server, served at the path-inserted URL the challenge names and at the bare URL for clients
 *   that look there.
 * - `/healthz`: liveness.
 *
 * No Origin allowlist: the endpoint authenticates with a bearer header, never cookies, so a
 * cross-site browser request carries no ambient credential to abuse.
 */
import {
	createMcpHandler,
	getOAuthProtectedResourceMetadataUrl,
	requireBearerAuth,
	type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import { MCP_SCOPE } from "./auth.ts";
import { createVideoServer, type ToolDeps } from "./tools.ts";

export interface AppOptions extends ToolDeps {
	/** The MCP resource URL; its path is where the MCP endpoint is served. */
	resource: string;
	issuer: string;
	verifier: OAuthTokenVerifier;
}

const PRM_PATH = "/.well-known/oauth-protected-resource";

/** Build the server's fetch handler. */
export function createApp(options: AppOptions): (request: Request) => Promise<Response> {
	const resource = new URL(options.resource);
	const mcpPath = resource.pathname;
	const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(resource);
	const metadata = JSON.stringify({
		resource: options.resource,
		authorization_servers: [options.issuer],
		scopes_supported: [MCP_SCOPE],
		bearer_methods_supported: ["header"],
		resource_name: "Video Understand",
	});
	const metadataPaths = [PRM_PATH, `${PRM_PATH}${mcpPath}`];

	const gate = requireBearerAuth({
		verifier: options.verifier,
		requiredScopes: [MCP_SCOPE],
		resourceMetadataUrl,
		expectedResource: resource,
	});
	const mcp = createMcpHandler(() => createVideoServer(options), {
		onerror: error => console.error("MCP handler error:", error),
	});
	// RFC 6750 §3.1: a request with no credentials gets a challenge without an error code. The SDK's
	// gate would answer it with `invalid_token`.
	const challenge = `Bearer scope="${MCP_SCOPE}", resource_metadata="${resourceMetadataUrl}"`;

	return async request => {
		const { pathname } = new URL(request.url);
		if (pathname === mcpPath) {
			if (!request.headers.get("authorization")?.trim()) {
				return Response.json(
					{ error: "unauthorized", error_description: "Sign in to use this server" },
					{ status: 401, headers: { "WWW-Authenticate": challenge } },
				);
			}
			const auth = await gate(request);
			if (auth instanceof Response) return auth;
			return mcp.fetch(request, { authInfo: auth });
		}
		if (metadataPaths.includes(pathname)) {
			// Browser-based MCP clients read the metadata cross-origin.
			const cors = { "Access-Control-Allow-Origin": "*" };
			if (request.method === "OPTIONS") {
				return new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "GET" } });
			}
			if (request.method !== "GET" && request.method !== "HEAD") {
				return new Response(null, { status: 405, headers: { ...cors, Allow: "GET" } });
			}
			return new Response(metadata, { headers: { ...cors, "Content-Type": "application/json" } });
		}
		if (pathname === "/healthz") return new Response("ok");
		return new Response("Not found", { status: 404 });
	};
}
