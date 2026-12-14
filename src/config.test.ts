import { describe, expect, test } from "bun:test";
import { DEFAULT_MODEL, loadConfig } from "./config.ts";

const env = {
	PUBLIC_URL: "https://video-understand.grimes.id.au/",
	OAUTH_ISSUER: "https://auth.grimes.id.au/t/gp/e/video-understand",
	OPENROUTER_API_KEY: "or-key",
};

describe("loadConfig", () => {
	test("derives the resource from the public URL and defaults the rest", () => {
		expect(loadConfig(env)).toEqual({
			resource: "https://video-understand.grimes.id.au/mcp",
			issuer: "https://auth.grimes.id.au/t/gp/e/video-understand",
			openRouterApiKey: "or-key",
			model: DEFAULT_MODEL,
			port: 3000,
		});
	});

	test("takes the model and port from the environment", () => {
		expect(loadConfig({ ...env, VIDEO_MODEL: "google/gemini-2.5-pro", PORT: "8080" })).toMatchObject({
			model: "google/gemini-2.5-pro",
			port: 8080,
		});
	});

	test("names every missing variable", () => {
		expect(() => loadConfig({})).toThrow(
			"Invalid configuration: PUBLIC_URL is required; OAUTH_ISSUER is required; OPENROUTER_API_KEY is required",
		);
	});

	test("refuses plain http except on localhost", () => {
		expect(() => loadConfig({ ...env, OAUTH_ISSUER: "http://auth.grimes.id.au" })).toThrow("OAUTH_ISSUER must be an https URL");
		expect(loadConfig({ ...env, PUBLIC_URL: "http://localhost:3000" }).resource).toBe("http://localhost:3000/mcp");
	});

	test("refuses an invalid port", () => {
		expect(() => loadConfig({ ...env, PORT: "http" })).toThrow("PORT must be a TCP port number");
	});
});
