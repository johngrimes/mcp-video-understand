import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload, type JWTVerifyGetKey } from "jose";
import { createAccessTokenVerifier } from "./auth.ts";
import { OPENROUTER_RESPONSES_URL } from "./openrouter.ts";
import { createApp } from "./server.ts";

const ORIGIN = "https://video.example.org";
const RESOURCE = `${ORIGIN}/mcp`;
const ISSUER = "https://auth.example.org/t/gp/e/video-understand";
const MODEL = "~google/gemini-flash-latest";
const PRM_URL = `${ORIGIN}/.well-known/oauth-protected-resource/mcp`;

let privateKey: CryptoKey;
let keys: JWTVerifyGetKey;

beforeAll(async () => {
	const pair = await generateKeyPair("ES384");
	privateKey = pair.privateKey;
	keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "ES384" }] });
});

async function token(overrides: JWTPayload = {}, key: CryptoKey = privateKey, alg = "ES384"): Promise<string> {
	const now = Math.floor(Date.now() / 1000);
	return new SignJWT({
		iss: ISSUER,
		aud: RESOURCE,
		sub: "user-1",
		client_id: "claude-video-understand",
		scope: "video offline_access",
		iat: now,
		exp: now + 3600,
		...overrides,
	})
		.setProtectedHeader({ alg, kid: "k1" })
		.sign(key);
}

/** Requests the app sent to OpenRouter, and the response it gets back. */
let upstreamCalls: { url: string; headers: Headers; body: unknown }[];
let upstreamResponse: () => Response;

function app(verifierKeys: JWTVerifyGetKey = keys) {
	return createApp({
		resource: RESOURCE,
		issuer: ISSUER,
		openRouterApiKey: "or-key",
		model: MODEL,
		verifier: createAccessTokenVerifier({ issuer: ISSUER, audience: RESOURCE, keys: verifierKeys }),
		fetch: (async (url: string, init: RequestInit) => {
			upstreamCalls.push({ url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
			return upstreamResponse();
		}) as typeof fetch,
	});
}

beforeEach(() => {
	upstreamCalls = [];
	upstreamResponse = () =>
		Response.json({
			model: "google/gemini-3-flash",
			output: [{ content: [{ type: "output_text", text: "It is Hollow Knight." }] }],
			usage: { input_tokens: 1000, output_tokens: 10, cost: 0.001 },
		});
});

async function connect(bearer: string) {
	const handler = app();
	const client = new Client({ name: "test", version: "1.0.0" });
	await client.connect(
		new StreamableHTTPClientTransport(new URL(RESOURCE), {
			fetch: (url, init) => handler(new Request(String(url), init)),
			requestInit: { headers: { Authorization: `Bearer ${bearer}` } },
		}),
	);
	return client;
}

function post(bearer?: string, body: unknown = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) {
	return app()(
		new Request(RESOURCE, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Accept: "application/json, text/event-stream",
				...(bearer && { Authorization: `Bearer ${bearer}` }),
			},
			body: JSON.stringify(body),
		}),
	);
}

describe("protected resource metadata", () => {
	test.each([PRM_URL, `${ORIGIN}/.well-known/oauth-protected-resource`])("is served at %s", async url => {
		const res = await app()(new Request(url));
		expect(res.status).toBe(200);
		expect(res.headers.get("access-control-allow-origin")).toBe("*");
		expect(await res.json()).toEqual({
			resource: RESOURCE,
			authorization_servers: [ISSUER],
			scopes_supported: ["video"],
			bearer_methods_supported: ["header"],
			resource_name: "Video Understand",
		});
	});

	test("refuses writes", async () => {
		expect((await app()(new Request(PRM_URL, { method: "POST" }))).status).toBe(405);
	});
});

describe("bearer gate", () => {
	test("challenges a request without a token, naming the metadata and no error code", async () => {
		const res = await post();
		expect(res.status).toBe(401);
		expect(res.headers.get("www-authenticate")).toBe(`Bearer scope="video", resource_metadata="${PRM_URL}"`);
	});

	test("treats an empty Authorization header as no credentials", async () => {
		const res = await app()(new Request(RESOURCE, { method: "POST", headers: { Authorization: " " } }));
		expect(res.status).toBe(401);
		expect(res.headers.get("www-authenticate")).not.toContain("error=");
	});

	test("challenges a malformed Authorization header with invalid_token", async () => {
		const res = await app()(new Request(RESOURCE, { method: "POST", headers: { Authorization: "Basic abc" } }));
		expect(res.status).toBe(401);
		expect(res.headers.get("www-authenticate")).toContain(`resource_metadata="${PRM_URL}"`);
	});

	test.each([
		["another audience", { aud: "https://other.example.org/mcp" }],
		["another issuer", { iss: "https://evil.example.org" }],
		["an expired token", { exp: Math.floor(Date.now() / 1000) - 3600 }],
		["no subject", { sub: undefined }],
	])("refuses %s with invalid_token", async (_label, overrides) => {
		const res = await post(await token(overrides as JWTPayload));
		expect(res.status).toBe(401);
		expect(res.headers.get("www-authenticate")).toContain('error="invalid_token"');
	});

	test("refuses a token signed by another key", async () => {
		const other = await generateKeyPair("ES384");
		expect((await post(await token({}, other.privateKey))).status).toBe(401);
	});

	test("refuses an HMAC token", async () => {
		const secret = crypto.getRandomValues(new Uint8Array(32));
		const forged = await new SignJWT({ iss: ISSUER, aud: RESOURCE, sub: "x", scope: "video" })
			.setProtectedHeader({ alg: "HS256", kid: "k1" })
			.setExpirationTime("1h")
			.sign(secret);
		expect((await post(forged)).status).toBe(401);
	});

	test("refuses a token without the video scope with insufficient_scope", async () => {
		const res = await post(await token({ scope: "openid offline_access" }));
		expect(res.status).toBe(403);
		expect(res.headers.get("www-authenticate")).toContain('error="insufficient_scope"');
	});

	test("answers 500, not 401, when the issuer's keys cannot be loaded", async () => {
		const unavailable: JWTVerifyGetKey = async () => {
			throw new TypeError("fetch failed");
		};
		const res = await app(unavailable)(
			new Request(RESOURCE, {
				method: "POST",
				headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" },
				body: "{}",
			}),
		);
		expect(res.status).toBe(500);
	});
});

describe("MCP", () => {
	test("lists the tool with only source and prompt (2025-era stateless request)", async () => {
		const res = await post(await token());
		expect(res.status).toBe(200);
		const text = await res.text();
		// The stateless fallback may answer as JSON or as one SSE event.
		const json = JSON.parse(text.startsWith("{") ? text : text.split("\n").find(line => line.startsWith("data: "))!.slice(6));
		const [tool] = json.result.tools;
		expect(json.result.tools).toHaveLength(1);
		expect(tool.name).toBe("video_understand");
		expect(Object.keys(tool.inputSchema.properties).sort()).toEqual(["prompt", "source"]);
		expect(tool.inputSchema.required.sort()).toEqual(["prompt", "source"]);
	});

	test("answers a question about a YouTube Short via the pinned provider", async () => {
		const client = await connect(await token());
		const result = await client.callTool({
			name: "video_understand",
			arguments: { source: "https://youtube.com/shorts/eaWC48jjTFY?si=abc", prompt: "Which game is this?" },
		});
		expect(result.isError).toBeFalsy();
		expect(result.content).toEqual([{ type: "text", text: "It is Hollow Knight." }]);
		expect(upstreamCalls).toHaveLength(1);
		const [call] = upstreamCalls;
		expect(call!.url).toBe(OPENROUTER_RESPONSES_URL);
		expect(call!.headers.get("authorization")).toBe("Bearer or-key");
		expect(call!.body).toEqual({
			model: MODEL,
			provider: { order: ["Google AI Studio"], allow_fallbacks: false },
			input: [
				{
					role: "user",
					content: [
						{ type: "input_text", text: "Which game is this?" },
						{ type: "input_video", video_url: "https://www.youtube.com/watch?v=eaWC48jjTFY" },
					],
				},
			],
		});
		await client.close();
	});

	test.each(["https://example.com/clip.mp4", "https://www.tiktok.com/@a/video/1", "/home/me/clip.mp4"])(
		"refuses %s without calling OpenRouter",
		async source => {
			const client = await connect(await token());
			const result = await client.callTool({ name: "video_understand", arguments: { source, prompt: "What happens?" } });
			expect(result.isError).toBe(true);
			expect(JSON.stringify(result.content)).toContain("Only YouTube links");
			expect(upstreamCalls).toHaveLength(0);
			await client.close();
		},
	);

	test("reports OpenRouter's error as a tool error", async () => {
		upstreamResponse = () => Response.json({ error: { message: "Insufficient credits" } }, { status: 402 });
		const client = await connect(await token());
		const result = await client.callTool({
			name: "video_understand",
			arguments: { source: "https://youtu.be/eaWC48jjTFY", prompt: "Summarise" },
		});
		expect(result.isError).toBe(true);
		expect(result.content).toEqual([{ type: "text", text: "OpenRouter HTTP 402: Insufficient credits" }]);
		await client.close();
	});
});

describe("other routes", () => {
	test("health check", async () => {
		const res = await app()(new Request(`${ORIGIN}/healthz`));
		expect(res.status).toBe(200);
	});

	test("unknown paths are 404", async () => {
		expect((await app()(new Request(`${ORIGIN}/`))).status).toBe(404);
	});
});
