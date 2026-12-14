import { describe, expect, test } from "bun:test";
import { askAboutVideo } from "./openrouter.ts";

function ask(response: Response) {
	return askAboutVideo({
		apiKey: "k",
		model: "m",
		videoUrl: "https://www.youtube.com/watch?v=eaWC48jjTFY",
		prompt: "p",
		fetch: (async () => response) as unknown as typeof fetch,
	});
}

describe("askAboutVideo", () => {
	test("joins the output text parts and reports usage", async () => {
		const answer = await ask(
			Response.json({
				model: "google/gemini-3-flash",
				output: [
					{ content: [{ type: "reasoning" }, { type: "output_text", text: "One." }] },
					{ content: [{ type: "output_text", text: "Two." }] },
				],
				usage: { input_tokens: 5, output_tokens: 2, cost: 0.5 },
			}),
		);
		expect(answer).toEqual({ text: "One.\nTwo.", model: "google/gemini-3-flash", inputTokens: 5, outputTokens: 2, costUsd: 0.5 });
	});

	test("reports a non-JSON error body with its status", async () => {
		await expect(ask(new Response("Bad gateway", { status: 502 }))).rejects.toThrow("OpenRouter HTTP 502: Bad gateway");
	});

	test("reports an error in a 200 response", async () => {
		await expect(ask(Response.json({ error: { message: "Provider refused the video" } }))).rejects.toThrow(
			"OpenRouter HTTP 200: Provider refused the video",
		);
	});

	test("adds the provider's own error when OpenRouter passes it on", async () => {
		await expect(
			ask(
				Response.json(
					{ error: { message: "Provider returned error", metadata: { raw: "Video unavailable", provider_name: "Google AI Studio" } } },
					{ status: 502 },
				),
			),
		).rejects.toThrow("OpenRouter HTTP 502: Provider returned error (Video unavailable)");
	});

	test("refuses an answer with no text", async () => {
		await expect(ask(Response.json({ output: [] }))).rejects.toThrow("The model returned no text");
	});
});
