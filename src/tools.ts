import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { askAboutVideo } from "./openrouter.ts";
import { youtubeWatchUrl } from "./youtube.ts";

export const SERVER_NAME = "video-understand";
export const SERVER_VERSION = "0.1.0";
export const TOOL_NAME = "video_understand";

export interface ToolDeps {
	openRouterApiKey: string;
	model: string;
	fetch?: typeof fetch;
}

const DESCRIPTION = [
	"Ask a video-capable model (Gemini) a question about a YouTube video: what happens in it, what is said or shown on screen, where something happens.",
	"`source`: a YouTube link in any form (watch, shorts, youtu.be, live, embed). Other sites and video files are not supported.",
	"`prompt`: the question; ask for timestamps or on-screen text when needed.",
	"Each call costs money and can take a minute or more on long videos.",
].join("\n");

function failure(text: string): CallToolResult {
	return { isError: true, content: [{ type: "text", text }] };
}

/** Build a server instance with the `video_understand` tool (one per request; it holds no state). */
export function createVideoServer(deps: ToolDeps): McpServer {
	const server = new McpServer({ name: SERVER_NAME, title: "Video Understand", version: SERVER_VERSION });
	server.registerTool(
		TOOL_NAME,
		{
			title: "Video Understand",
			description: DESCRIPTION,
			inputSchema: z.object({
				source: z.string().describe("YouTube URL"),
				prompt: z.string().min(1).describe("Question or instruction about the video"),
			}),
			annotations: { readOnlyHint: true, openWorldHint: true },
		},
		async ({ source, prompt }, ctx): Promise<CallToolResult> => {
			const videoUrl = youtubeWatchUrl(source);
			if (!videoUrl) {
				return failure(
					`${source} is not a YouTube video link. Only YouTube links (watch, shorts, youtu.be, live, embed) are supported.`,
				);
			}
			const started = Date.now();
			const log = {
				subject: ctx.http?.authInfo?.extra?.subject,
				client: ctx.http?.authInfo?.clientId,
				video: videoUrl,
				model: deps.model,
			};
			try {
				const answer = await askAboutVideo({
					apiKey: deps.openRouterApiKey,
					model: deps.model,
					videoUrl,
					prompt,
					signal: ctx.mcpReq.signal,
					fetch: deps.fetch,
				});
				console.log(
					JSON.stringify({
						event: "video_understand",
						...log,
						model: answer.model,
						inputTokens: answer.inputTokens,
						outputTokens: answer.outputTokens,
						costUsd: answer.costUsd,
						ms: Date.now() - started,
					}),
				);
				return { content: [{ type: "text", text: answer.text }] };
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				console.error(JSON.stringify({ event: "video_understand_failed", ...log, error: message, ms: Date.now() - started }));
				return failure(message);
			}
		},
	);
	return server;
}
