/**
 * A scripted, keyless provider for integration tests inside real Pi.
 *
 * Models mock/strong, mock/mid, mock/cheap. Each reply follows a script chosen by MOCK_SCRIPT and
 * the number of tool results so far. Usage imitates a prefix cache: a model reads from cache the
 * prompt it saw on its own previous call if that call was under MOCK_CACHE_TTL seconds ago, and
 * writes the rest. Prompt size is the transcript's characters / 4.
 */
import {
	type AssistantMessage,
	calculateCost,
	createAssistantMessageEventStream,
	type Model,
	type Api,
	type SimpleStreamOptions,
	type ToolCall,
} from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type Step = { tool: string; args: Record<string, unknown> } | { text: string };

const SCRIPTS: Record<string, Step[]> = {
	// Two failed commands in a row, then a fix and a passing check.
	stepup: [
		{ tool: "bash", args: { command: "ls" } },
		{ tool: "bash", args: { command: "false" } },
		{ tool: "bash", args: { command: "false" } },
		{ tool: "write", args: { path: "fix.txt", content: "fixed\n" } },
		{ tool: "bash", args: { command: "sh -c 'exit 0'" } },
		{ tool: "bash", args: { command: "cat fix.txt" } },
		{ tool: "bash", args: { command: "cat fix.txt" } },
		{ tool: "bash", args: { command: "cat fix.txt" } },
		{ tool: "bash", args: { command: "cat fix.txt" } },
		{ tool: "bash", args: { command: "cat fix.txt" } },
		{ text: "Done." },
	],
	// An ordinary search: two greps that find nothing (exit 1, not an error in intent), then an
	// edit. Used to observe interim scenario S1 (non-zero exits read as failures).
	grepmiss: [
		{ tool: "bash", args: { command: "printf 'def parse():\\n    pass\\n' > util.py" } },
		{ tool: "bash", args: { command: "grep -rn 'parse_legacy' ." } },
		{ tool: "bash", args: { command: "grep -rn 'LegacyParser' ." } },
		{ tool: "write", args: { path: "util.py", content: "def parse():\n    return 1\n" } },
		{ tool: "bash", args: { command: "cat util.py" } },
		{ tool: "bash", args: { command: "cat util.py" } },
		{ text: "Done." },
	],
	// Touches a sensitive path.
	floor: [
		{ tool: "bash", args: { command: "ls" } },
		{ tool: "bash", args: { command: "mkdir -p payments && echo 1 > payments/fx.py" } },
		{ tool: "read", args: { path: "payments/fx.py" } },
		{ tool: "bash", args: { command: "ls" } },
		{ text: "Done." },
	],
	// For the setModel probe and the subtask test.
	short: [
		{ tool: "bash", args: { command: "echo one" } },
		{ tool: "bash", args: { command: "echo two" } },
		{ text: "Done." },
	],
	subtask: [
		{
			tool: "delegate_subtask",
			args: {
				title: "write a file",
				goal: "Create sub.txt containing hello",
				known: "The repo is empty.",
				files: ["sub.txt"],
				constraints: "Touch only sub.txt",
				acceptance: "cat sub.txt prints hello",
			},
		},
		{ text: "Done." },
	],
};

const cacheByModel = new Map<string, { prompt: number; at: number }>();

function charsOf(x: unknown): number {
	return JSON.stringify(x ?? "").length;
}

export default function (pi: ExtensionAPI) {
	const ttl = Number(process.env.MOCK_CACHE_TTL ?? 300);
	const scriptName = process.env.MOCK_SCRIPT ?? "short";
	pi.registerProvider("mock", {
		baseUrl: "http://mock.invalid",
		apiKey: "mock-key",
		api: "mock-api",
		models: [
			{ id: "strong", name: "Mock strong", reasoning: true, input: ["text"], cost: { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 }, contextWindow: 200000, maxTokens: 8000 },
			{ id: "mid", name: "Mock mid", reasoning: true, input: ["text"], cost: { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 }, contextWindow: 200000, maxTokens: 8000 },
			{ id: "cheap", name: "Mock cheap", reasoning: true, input: ["text"], cost: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 }, contextWindow: 200000, maxTokens: 8000 },
		],
		streamSimple(model: Model<Api>, context, options?: SimpleStreamOptions) {
			const stream = createAssistantMessageEventStream();
			(async () => {
				const messages = context.messages as unknown as { role: string; content: unknown }[];
				// A sub-task child gets its own script: one write, then done.
				const isChild = messages.some((m) => m.role === "user" && charsOf(m.content) > 0 && String(JSON.stringify(m.content)).includes("# Sub-task:"));
				const script: Step[] = isChild
					? [{ tool: "write", args: { path: "sub.txt", content: "hello\n" } }, { text: "Wrote sub.txt." }]
					: (SCRIPTS[scriptName] ?? SCRIPTS.short!);
				const done = messages.filter((m) => m.role === "toolResult").length;
				const step = script[Math.min(done, script.length - 1)]!;

				const prompt = Math.ceil(messages.reduce((s, m) => s + charsOf(m.content), 0) / 4) + 2000;
				const now = Date.now();
				const prev = cacheByModel.get(model.id);
				const cacheRead = prev && (now - prev.at) / 1000 < ttl ? Math.min(prev.prompt, prompt) : 0;
				cacheByModel.set(model.id, { prompt, at: now });

				const out: AssistantMessage = {
					role: "assistant",
					content: [],
					api: model.api,
					provider: model.provider,
					model: model.id,
					usage: {
						input: 0,
						output: 40,
						cacheRead,
						cacheWrite: prompt - cacheRead,
						totalTokens: prompt + 40,
						cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
					},
					stopReason: "stop",
					timestamp: now,
				};
				stream.push({ type: "start", partial: out });
				if ("text" in step) {
					out.content.push({ type: "text", text: `[${model.id} effort=${options?.reasoning ?? "none"}] ${step.text}` });
				} else {
					const tc: ToolCall = { type: "toolCall", id: `call_${done}_${now}`, name: step.tool, arguments: step.args as never };
					out.content.push({ type: "text", text: `[${model.id} effort=${options?.reasoning ?? "none"}]` });
					out.content.push(tc);
					out.stopReason = "toolUse";
				}
				calculateCost(model, out.usage);
				stream.push({ type: "done", reason: out.stopReason as "stop" | "toolUse", message: out });
				stream.end();
			})();
			return stream;
		},
	});
}
