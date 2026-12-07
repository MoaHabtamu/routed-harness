/**
 * Session features, recomputed from the transcript before every LLM call.
 *
 * Reading them from the messages Pi passes to the router (rather than keeping counters)
 * makes them deterministic and replayable from a saved session, and they follow
 * Pi's session tree and compaction automatically.
 */
import type { SessionFeatures } from "./types.ts";

/** Minimal structural view of pi-ai messages, so this module does not need Pi at runtime. */
export interface MsgText {
	type: "text";
	text: string;
}
export interface MsgThinking {
	type: "thinking";
	thinking: string;
}
export interface MsgToolCall {
	type: "toolCall";
	id: string;
	name: string;
	arguments: Record<string, unknown>;
}
export interface MsgUsage {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
}
export type AnyMessage =
	| { role: "system"; content: string | MsgText[]; toolsAdded?: unknown[] }
	| { role: "user"; content: string | ({ type: string; text?: string })[]; timestamp?: number }
	| {
			role: "assistant";
			content: (MsgText | MsgThinking | MsgToolCall | { type: string })[];
			provider: string;
			model: string;
			usage: MsgUsage;
			stopReason?: string;
			timestamp?: number;
			durationMs?: number;
	  }
	| {
			role: "toolResult";
			toolCallId: string;
			toolName: string;
			content: ({ type: string; text?: string })[];
			isError: boolean;
			timestamp?: number;
	  };

/** Test runners, matched at the start of a command segment (after wrappers are stripped). */
const TEST_RUNNER =
	/^(pytest|py\.test|python[0-9.]* (-\S+ )*-m (pytest|unittest)|tox|nox|(npm|yarn|pnpm) (run )?test|npx (jest|vitest|mocha)|jest|vitest|mocha|go test|cargo test|mvn( -\S+)* test|gradle(w)? test|\.\/gradlew test|rspec|phpunit|make (test|check)|ctest|dotnet test|bundle exec rspec|bin\/rails test|\.\/(run)?tests?(\.\w+)?\b)/;
/** Prefixes that wrap the real command. */
const WRAPPER = /^((\w+=\S*|timeout( -\S+)* \d+\w?|uv run|poetry run|pipenv run|hatch run|xvfb-run( -\S+)*|sudo|env|nice|time|conda run( -\S+)*( \S+)?) +)/;

const EDIT_TOOLS = new Set(["edit", "write"]);
const PATH_TOOLS = new Set(["read", "edit", "write", "ls", "grep", "find"]);
const DEFAULT_OUTPUT_TOKENS = 600;

/** Rough token count: 4 characters per token. Used only for content not yet billed. */
export function estimateTokens(chars: number): number {
	return Math.ceil(chars / 4);
}

function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.map((b) => {
			if (!b || typeof b !== "object") return "";
			const o = b as Record<string, unknown>;
			if (typeof o.text === "string") return o.text;
			if (typeof o.thinking === "string") return o.thinking;
			if (o.type === "toolCall") return JSON.stringify(o.arguments ?? {}) + String(o.name ?? "");
			return "";
		})
		.join("\n");
}

function messageChars(m: AnyMessage): number {
	let n = textOf(m.content).length;
	if (m.role === "system" && m.toolsAdded) n += JSON.stringify(m.toolsAdded).length;
	return n;
}

export function isTestCommand(cmd: string): boolean {
	for (let seg of cmd.split(/&&|\|\||[;|\n]/)) {
		seg = seg.trim().replace(/^\(+/, "");
		for (let i = 0; i < 5; i++) {
			const m = seg.match(WRAPPER);
			if (!m) break;
			seg = seg.slice(m[0].length);
		}
		if (TEST_RUNNER.test(seg)) return true;
	}
	return false;
}

/** Pull plausible file paths out of a shell command. */
export function pathsInCommand(cmd: string): string[] {
	const out = new Set<string>();
	for (const tok of cmd.split(/[\s;&|<>()'"`=]+/)) {
		if (!tok || tok.startsWith("-") || tok.length > 200) continue;
		if (tok.includes("/") || /\.[a-z0-9]{1,5}$/i.test(tok)) {
			if (/^[a-z]+:\/\//i.test(tok)) continue;
			out.add(tok.replace(/^\.\//, ""));
		}
	}
	return [...out];
}

export function firstUserText(messages: readonly AnyMessage[]): string {
	const m = messages.find((x) => x.role === "user");
	return m ? textOf(m.content) : "";
}

export function extractFeatures(messages: readonly AnyMessage[]): SessionFeatures {
	const calls = new Map<string, { name: string; args: Record<string, unknown>; callIdx: number }>();
	const editsPerFile = new Map<string, number>();
	const touched = new Set<string>();
	const thinkingBlocksByModel: Record<string, number> = {};

	let callIndex = 0;
	let userTurns = 0;
	let editsTotal = 0;
	let outputSum = 0;
	let lastAssistantIdx = -1;
	let lastAssistant: Extract<AnyMessage, { role: "assistant" }> | null = null;

	/** Per assistant call: did it make progress? */
	const progressByCall: boolean[] = [];
	const bashResults: boolean[] = []; // true = failed
	let failingTestRuns = 0;
	let testRuns = 0;
	let lastTestPassed: boolean | null = null;
	let lastEditPos = -1;
	let lastTestPos = -1;

	messages.forEach((m, pos) => {
		if (m.role === "user") userTurns++;
		if (m.role === "assistant") {
			callIndex++;
			lastAssistantIdx = pos;
			lastAssistant = m;
			outputSum += m.usage?.output ?? 0;
			progressByCall.push(false);
			const key = `${m.provider}/${m.model}`;
			for (const b of m.content) {
				if (b.type === "thinking") thinkingBlocksByModel[key] = (thinkingBlocksByModel[key] ?? 0) + 1;
				if (b.type === "toolCall") {
					const tc = b as MsgToolCall;
					calls.set(tc.id, { name: tc.name, args: tc.arguments ?? {}, callIdx: callIndex - 1 });
				}
			}
		}
		if (m.role === "toolResult") {
			const call = calls.get(m.toolCallId);
			const name = call?.name ?? m.toolName;
			const args = call?.args ?? {};
			const ownerCall = call?.callIdx ?? progressByCall.length - 1;
			const path = typeof args.path === "string" ? args.path : null;
			if (path && PATH_TOOLS.has(name)) touched.add(path.replace(/^\.\//, ""));
			if (EDIT_TOOLS.has(name) && !m.isError) {
				editsTotal++;
				lastEditPos = pos;
				if (path) editsPerFile.set(path, (editsPerFile.get(path) ?? 0) + 1);
				if (ownerCall >= 0) progressByCall[ownerCall] = true;
			}
			if (name === "bash") {
				const cmd = typeof args.command === "string" ? args.command : "";
				for (const p of pathsInCommand(cmd)) touched.add(p);
				bashResults.push(m.isError);
				if (isTestCommand(cmd)) {
					testRuns++;
					lastTestPos = pos;
					if (m.isError) {
						failingTestRuns++;
						lastTestPassed = false;
					} else {
						failingTestRuns = 0;
						lastTestPassed = true;
						if (ownerCall >= 0) progressByCall[ownerCall] = true;
					}
				}
			}
		}
	});

	let consecutiveFailedCommands = 0;
	for (let i = bashResults.length - 1; i >= 0 && bashResults[i]; i--) consecutiveFailedCommands++;
	const recentFailedCommands = bashResults.slice(-6).filter(Boolean).length;

	// Calls without progress, counted back from the latest call. The latest call's tool
	// results are already in the transcript, so it counts.
	let callsWithoutProgress = 0;
	for (let i = progressByCall.length - 1; i >= 0 && !progressByCall[i]; i--) callsWithoutProgress++;

	let sameFileEditsMax = 0;
	let hotFile: string | null = null;
	for (const [f, n] of editsPerFile) {
		if (n > sameFileEditsMax) {
			sameFileEditsMax = n;
			hotFile = f;
		}
	}

	// Prefix size of the next request: what the provider counted as input on the latest
	// response, plus that response's output, plus everything appended since.
	let prefixTokens: number;
	let newTokens: number;
	const la = lastAssistant as Extract<AnyMessage, { role: "assistant" }> | null;
	if (la && la.usage && la.usage.input + la.usage.cacheRead + la.usage.cacheWrite > 0) {
		const billedIn = la.usage.input + la.usage.cacheRead + la.usage.cacheWrite;
		let after = 0;
		for (let i = lastAssistantIdx + 1; i < messages.length; i++) after += messageChars(messages[i]!);
		newTokens = la.usage.output + estimateTokens(after);
		prefixTokens = billedIn + newTokens;
	} else {
		const all = messages.reduce((s, m) => s + messageChars(m), 0);
		prefixTokens = estimateTokens(all);
		newTokens = prefixTokens;
	}

	const taskText = firstUserText(messages);
	const phase: SessionFeatures["phase"] = editsTotal === 0 ? "explore" : lastTestPos > lastEditPos ? "verify" : "edit";

	return {
		callIndex,
		userTurns,
		prefixTokens,
		newTokens,
		recentFailedCommands,
		consecutiveFailedCommands,
		failingTestRuns,
		testRuns,
		lastTestPassed,
		sameFileEditsMax,
		hotFile,
		callsWithoutProgress,
		editsTotal,
		filesTouched: [...touched],
		sensitiveTouched: [],
		taskChars: taskText.length,
		taskText,
		phase,
		avgOutputTokens: callIndex > 0 ? Math.max(1, Math.round(outputSum / callIndex)) : DEFAULT_OUTPUT_TOKENS,
		thinkingBlocksByModel,
	};
}
