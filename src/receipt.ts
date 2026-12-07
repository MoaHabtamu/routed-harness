/**
 * The end-of-task receipt: model mix, cost, cache hit rate, and an estimate of what the same
 * work would have cost pinned to configuration A's model.
 *
 * The pinned estimate reprices each call's prompt and output tokens at the pinned model's
 * prices, simulating one model's cache: a call reuses the previous call's prompt as cached if it
 * came within the cache lifetime and no compaction intervened. It is an estimate: a pinned model
 * would have taken a different path, with a different number of calls and tokens.
 */
import { priceCall } from "./economics.ts";
import type { PoolModel } from "./types.ts";

export interface CallRow {
	model: string;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	costUsd: number;
	startedAt: number;
	durationMs: number | null;
	/** Cache epoch at the time of the call; a change means a compaction happened before it. */
	epoch: number;
	level: "call" | "subtask";
}

export interface Receipt {
	calls: number;
	subtaskCalls: number;
	models: Record<string, { calls: number; costUsd: number; share: number }>;
	costUsd: number;
	tokens: { input: number; cacheRead: number; cacheWrite: number; output: number };
	cacheHitRate: number;
	switches: number;
	medianCallSec: number | null;
	pinnedEstimate: { model: string; costUsd: number; label: string };
	savingsVsPinnedUsd: number;
	/** Pi's own cache refreshes (not routed, not in `costUsd`): count and Pi's estimated cost. */
	cacheWarming: { count: number; estCostUsd: number };
}

export function median(xs: number[]): number | null {
	if (xs.length === 0) return null;
	const s = [...xs].sort((a, b) => a - b);
	const m = Math.floor(s.length / 2);
	return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function buildReceipt(rows: CallRow[], switches: number, pinned: PoolModel, warming = { count: 0, estCostUsd: 0 }): Receipt {
	const models: Receipt["models"] = {};
	const tokens = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
	let cost = 0;
	for (const r of rows) {
		const m = (models[r.model] ??= { calls: 0, costUsd: 0, share: 0 });
		m.calls++;
		m.costUsd += r.costUsd;
		cost += r.costUsd;
		tokens.input += r.input;
		tokens.cacheRead += r.cacheRead;
		tokens.cacheWrite += r.cacheWrite;
		tokens.output += r.output;
	}
	for (const m of Object.values(models)) {
		m.share = rows.length ? m.calls / rows.length : 0;
		m.costUsd = round(m.costUsd);
	}
	const prompt = tokens.input + tokens.cacheRead + tokens.cacheWrite;

	// Pinned estimate over main-session calls in order (sub-task calls are repriced without cache).
	let pinnedCost = 0;
	let prev: CallRow | null = null;
	for (const r of rows) {
		const p = r.input + r.cacheRead + r.cacheWrite;
		let cached = 0;
		if (r.level === "call" && prev && prev.epoch === r.epoch && prev.durationMs !== null) {
			const gap = (r.startedAt - (prev.startedAt + prev.durationMs)) / 1000;
			if (gap < pinned.cacheTtlSec) cached = Math.min(p, prev.input + prev.cacheRead + prev.cacheWrite);
		}
		pinnedCost += priceCall(pinned, p, cached, r.output);
		if (r.level === "call") prev = r;
	}

	const durations = rows.filter((r) => r.durationMs !== null).map((r) => r.durationMs! / 1000);
	return {
		calls: rows.filter((r) => r.level === "call").length,
		subtaskCalls: rows.filter((r) => r.level === "subtask").length,
		models,
		costUsd: round(cost),
		tokens,
		cacheHitRate: prompt ? Math.round((tokens.cacheRead / prompt) * 1000) / 1000 : 0,
		switches,
		medianCallSec: median(durations),
		pinnedEstimate: { model: pinned.ref, costUsd: round(pinnedCost), label: "ESTIMATE: same tokens repriced on the pinned model; a pinned run would differ" },
		savingsVsPinnedUsd: round(pinnedCost - cost),
		cacheWarming: { count: warming.count, estCostUsd: round(warming.estCostUsd) },
	};
}

export function receiptText(r: Receipt): string {
	const lines = [
		"── Router receipt ──────────────────────────",
		`Calls: ${r.calls}${r.subtaskCalls ? ` (+${r.subtaskCalls} in sub-tasks)` : ""}   switches: ${r.switches}`,
		"Model mix:",
		...Object.entries(r.models)
			.sort((a, b) => b[1].calls - a[1].calls)
			.map(([m, v]) => `  ${m.padEnd(36)} ${String(v.calls).padStart(4)} calls  ${(v.share * 100).toFixed(0).padStart(3)}%  $${v.costUsd.toFixed(4)}`),
		`Cost: $${r.costUsd.toFixed(4)}   cache hit rate: ${(r.cacheHitRate * 100).toFixed(1)}%   median call: ${r.medianCallSec === null ? "n/a" : `${r.medianCallSec.toFixed(1)}s`}`,
		...(r.cacheWarming.count ? [`Pi cache refreshes: ${r.cacheWarming.count} (~$${r.cacheWarming.estCostUsd.toFixed(4)}, Pi's estimate, not in the cost above)`] : []),
		`Pinned to ${r.pinnedEstimate.model}: ~$${r.pinnedEstimate.costUsd.toFixed(4)} (estimate)   difference: ${r.savingsVsPinnedUsd >= 0 ? "saved" : "cost"} ~$${Math.abs(r.savingsVsPinnedUsd).toFixed(4)} (estimate)`,
		"────────────────────────────────────────────",
	];
	return lines.join("\n");
}

function round(x: number): number {
	return Math.round(x * 1e6) / 1e6;
}
