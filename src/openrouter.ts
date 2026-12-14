/**
 * Video understanding through OpenRouter's Responses API (`input_video`).
 *
 * YouTube URLs are passed by URL, and the request is pinned to Google AI Studio: it is the only
 * Gemini provider that accepts YouTube URLs, and without pinning, routing may pick Vertex and fail.
 */

export const OPENROUTER_RESPONSES_URL = "https://openrouter.ai/api/v1/responses";

/** The model's answer and what it cost. */
export interface VideoAnswer {
	text: string;
	model: string;
	inputTokens?: number;
	outputTokens?: number;
	costUsd?: number;
}

export interface AskOptions {
	apiKey: string;
	model: string;
	/** Canonical YouTube watch URL. */
	videoUrl: string;
	prompt: string;
	signal?: AbortSignal;
	fetch?: typeof fetch;
}

interface ResponsesResult {
	model?: string;
	/** `metadata.raw` carries the provider's own error, e.g. why a video could not be read. */
	error?: { message?: string; metadata?: { raw?: unknown } } | null;
	output?: { content?: { type: string; text?: string }[] }[];
	usage?: { input_tokens?: number; output_tokens?: number; cost?: number };
}

/** Longest slice of an upstream body quoted in an error message. */
const ERROR_EXCERPT = 500;

/**
 * Ask the model a question about a YouTube video.
 *
 * @throws {Error} when OpenRouter refuses the request, answers with something other than JSON, or
 *   returns no text
 */
export async function askAboutVideo(options: AskOptions): Promise<VideoAnswer> {
	const body = {
		model: options.model,
		provider: { order: ["Google AI Studio"], allow_fallbacks: false },
		input: [
			{
				role: "user",
				content: [
					{ type: "input_text", text: options.prompt },
					{ type: "input_video", video_url: options.videoUrl },
				],
			},
		],
	};
	const res = await (options.fetch ?? fetch)(OPENROUTER_RESPONSES_URL, {
		method: "POST",
		headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": "application/json" },
		body: JSON.stringify(body),
		signal: options.signal,
	});
	const raw = await res.text();
	let result: ResponsesResult;
	try {
		result = JSON.parse(raw);
	} catch {
		throw new Error(`OpenRouter HTTP ${res.status}: ${raw.slice(0, ERROR_EXCERPT)}`);
	}
	if (!res.ok || result.error) {
		const message = result.error?.message ?? raw.slice(0, ERROR_EXCERPT);
		const providerError = result.error?.metadata?.raw;
		const detail =
			providerError === undefined
				? ""
				: ` (${(typeof providerError === "string" ? providerError : JSON.stringify(providerError)).slice(0, ERROR_EXCERPT)})`;
		throw new Error(`OpenRouter HTTP ${res.status}: ${message}${detail}`);
	}

	const text = (result.output ?? [])
		.flatMap(item => item.content ?? [])
		.filter(part => part.type === "output_text" && part.text)
		.map(part => part.text)
		.join("\n");
	if (!text) throw new Error(`The model returned no text: ${raw.slice(0, ERROR_EXCERPT)}`);

	return {
		text,
		model: result.model ?? options.model,
		inputTokens: result.usage?.input_tokens,
		outputTokens: result.usage?.output_tokens,
		costUsd: result.usage?.cost,
	};
}
