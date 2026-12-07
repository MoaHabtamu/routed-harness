import { CacheTracker } from "../src/economics.ts";
import type { AnyMessage } from "../src/features.ts";
import { extractFeatures } from "../src/features.ts";
import { type DecideInput, initialState, type RouterState } from "../src/policy/decide.ts";
import { parsePolicy, type Policy } from "../src/policy/schema.ts";
import { readFileSync } from "node:fs";
import type { Advice, PoolModel, SessionFeatures, Tier } from "../src/types.ts";

export const POLICY_TEXT = readFileSync(new URL("../policy/policy.yaml", import.meta.url), "utf8");
export function policy(): Policy {
	return parsePolicy(POLICY_TEXT);
}

/** Frontier-like pool: strong $5 in, mid $2, cheap $1 (one fifth of strong). Cache read 0.1x, write 1.25x. */
export function pool(): Record<Tier, PoolModel> {
	const mk = (tier: Tier, provider: string, id: string, input: number, effort: "high" | "medium"): PoolModel => ({
		tier,
		ref: `${provider}/${id}`,
		provider,
		id,
		price: { input, output: input * 5, cacheRead: input * 0.1, cacheWrite: input * 1.25 },
		cacheTtlSec: 300,
		effort,
		midConvoEffort: true,
		writesBilled: provider !== "openai",
	});
	return {
		strong: mk("strong", "anthropic", "claude-opus-5-5", 5, "high"),
		mid: mk("mid", "openai", "gpt-6.2-sol", 2, "medium"),
		cheap: mk("cheap", "openai", "gpt-6-luna", 1, "medium"),
	};
}

export function features(over: Partial<SessionFeatures> = {}): SessionFeatures {
	return {
		...extractFeatures([{ role: "user", content: "Fix the bug in utils/strings.py" }]),
		...over,
	};
}

export function advice(tier: Tier, confidence = 0.9): Advice {
	return { engine: "test", tier, effort: "medium", confidence, rationale: "test", inputs: {} };
}

export function input(over: Partial<DecideInput> & { state?: RouterState } = {}): DecideInput {
	return {
		policy: policy(),
		pool: pool(),
		features: features(),
		advice: advice("mid"),
		state: initialState(),
		reason: "continuation",
		routingOff: false,
		spentUsd: 0,
		medianLatencySec: null,
		testRunsSoFar: 0,
		cache: new CacheTracker(),
		now: 1_000_000,
		...over,
	};
}

export function stateOn(tier: Tier, over: Partial<RouterState> = {}): RouterState {
	const p = pool();
	return { ...initialState(), tier, model: p[tier].ref, effort: p[tier].effort, callsSinceSwitch: 10, decisions: 10, ...over };
}

let id = 0;
export function assistant(tools: { name: string; args: Record<string, unknown> }[], model = "openai/gpt-6-luna", usage = { input: 1000, output: 200, cacheRead: 0, cacheWrite: 0 }): { msg: AnyMessage; ids: string[] } {
	const [provider, ...rest] = model.split("/");
	const ids = tools.map(() => `tc${++id}`);
	return {
		msg: {
			role: "assistant",
			provider: provider!,
			model: rest.join("/"),
			usage,
			content: tools.map((t, i) => ({ type: "toolCall", id: ids[i]!, name: t.name, arguments: t.args })),
		},
		ids,
	};
}

export function result(toolCallId: string, toolName: string, isError: boolean, text = "ok"): AnyMessage {
	return { role: "toolResult", toolCallId, toolName, isError, content: [{ type: "text", text }] };
}

/** Build a transcript from a list of single-tool steps. */
export function transcript(task: string, steps: { name: string; args: Record<string, unknown>; isError?: boolean }[]): AnyMessage[] {
	const out: AnyMessage[] = [{ role: "system", content: "system prompt" }, { role: "user", content: task }];
	for (const s of steps) {
		const a = assistant([{ name: s.name, args: s.args }]);
		out.push(a.msg, result(a.ids[0]!, s.name, s.isError ?? false));
	}
	return out;
}
