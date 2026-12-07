/**
 * Decision records. One JSON line per decision, written when the provider's usage for that
 * decision is known, so each line holds both the estimate and what was actually billed.
 * Non-decision events (cache resets, routing toggles, receipts) are separate lines with their
 * own `kind`.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Decision } from "./policy/decide.ts";
import type { Advice, CallEstimate, ReportedUsage, SessionFeatures } from "./types.ts";

export const TRACE_SCHEMA = "routed-harness/decision@1";

export interface DecisionRecord {
	schema: typeof TRACE_SCHEMA;
	kind: "decision";
	ts: string;
	session: string;
	task: string | null;
	decision: number;
	level: "call" | "subtask";
	reason: string;
	policy_version: string;
	engine: string | null;
	engine_input: Partial<SessionFeatures> | null;
	engine_output: Advice | null;
	rule: string;
	rules_fired: string[];
	from_model: string | null;
	model: string;
	tier: string;
	effort: string;
	switched: boolean;
	estimate: {
		stay: CallEstimate | null;
		switch: CallEstimate | null;
		premium_usd: number | null;
		steady_saving_usd: number | null;
		payback_calls: number | null;
		/** The estimate for the model actually chosen. */
		chosen: CallEstimate | null;
	};
	loses: Decision["loses"];
	cache_epoch: number;
	cache_state: Record<string, unknown>;
	spent_usd_before: number;
	explanation: string;
	actual: ReportedUsage | null;
	/** Estimate against reported usage, for the chosen model. */
	check: null | {
		est_usd: number;
		actual_usd: number;
		est_cached_tokens: number;
		actual_cached_tokens: number;
		est_prefix_tokens: number;
		actual_prefix_tokens: number;
	};
	/** Filled after the run by scripts/attach-outcomes.ts from the verifier's result. */
	outcome: null | { passed: boolean; source: string };
	subtask?: { title: string; spec_chars: number; exit: string; turns: number; stderr_tail?: string };
}

export interface EventRecord {
	schema: typeof TRACE_SCHEMA;
	kind: "cache_reset" | "cache_warm" | "routing_toggle" | "receipt" | "session_start" | "note";
	ts: string;
	session: string;
	task: string | null;
	data: Record<string, unknown>;
}

export class TraceWriter {
	readonly path: string;
	constructor(dir: string, sessionId: string) {
		this.path = join(dir, `${sessionId}.jsonl`);
		mkdirSync(dirname(this.path), { recursive: true });
	}
	write(rec: DecisionRecord | EventRecord): void {
		appendFileSync(this.path, `${JSON.stringify(rec)}\n`);
	}
}

/** Feature fields worth keeping in the record (the task text is truncated). */
export function featuresForTrace(f: SessionFeatures): Partial<SessionFeatures> {
	const { taskText, filesTouched, ...rest } = f;
	return { ...rest, taskText: taskText.slice(0, 200), filesTouched: filesTouched.slice(-15) };
}

export function checkEstimate(est: CallEstimate | null, actual: ReportedUsage | null): DecisionRecord["check"] {
	if (!est || !actual) return null;
	return {
		est_usd: est.usd,
		actual_usd: Math.round(actual.costUsd * 1e6) / 1e6,
		est_cached_tokens: est.cachedTokens,
		actual_cached_tokens: actual.cacheRead,
		est_prefix_tokens: est.prefixTokens,
		actual_prefix_tokens: actual.input + actual.cacheRead + actual.cacheWrite,
	};
}
