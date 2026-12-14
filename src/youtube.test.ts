import { describe, expect, test } from "bun:test";
import { youtubeWatchUrl } from "./youtube.ts";

describe("youtubeWatchUrl", () => {
	const watch = "https://www.youtube.com/watch?v=eaWC48jjTFY";

	test.each([
		"https://youtube.com/shorts/eaWC48jjTFY?si=9JMTEYLm8tnBoy_i",
		"https://www.youtube.com/watch?v=eaWC48jjTFY&t=42s",
		"https://m.youtube.com/watch?v=eaWC48jjTFY",
		"https://music.youtube.com/watch?v=eaWC48jjTFY",
		"https://youtu.be/eaWC48jjTFY?si=abc",
		"https://www.youtube.com/live/eaWC48jjTFY",
		"https://www.youtube.com/embed/eaWC48jjTFY",
		"https://www.youtube-nocookie.com/embed/eaWC48jjTFY",
		"  https://youtu.be/eaWC48jjTFY  ",
	])("normalizes %s", input => {
		expect(youtubeWatchUrl(input)).toBe(watch);
	});

	test.each([
		"https://www.youtube.com/@somechannel",
		"https://www.youtube.com/watch",
		"https://www.youtube.com/watch?v=a",
		"https://www.youtube.com/watch?v=xxxxxx",
		"https://youtu.be/eaWC48jjTFY1",
		"https://notyoutube.com/watch?v=eaWC48jjTFY",
		"https://youtube.com.evil.example/watch?v=eaWC48jjTFY",
		"ftp://youtube.com/watch?v=eaWC48jjTFY",
		"https://example.com/clip.mp4",
		"./clip.mp4",
		"",
	])("rejects %s", input => {
		expect(youtubeWatchUrl(input)).toBeUndefined();
	});
});
