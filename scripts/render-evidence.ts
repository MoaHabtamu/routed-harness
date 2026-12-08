/**
 * Renders decision records from a keyless scenario trace the way /route shows them, with the
 * mock models renamed to the production models they stand in for. Used to build the public
 * halves of the interim scenarios from observed runs (interim/world/evidence/).
 *
 *   node --experimental-strip-types scripts/render-evidence.ts <trace.jsonl> <decision>[,<decision>...] [--json]
 *   node --experimental-strip-types scripts/render-evidence.ts <trace.jsonl> receipt
 */
import { readFileSync } from "node:fs";
import { explainDecision } from "../src/explain.ts";
import { type Receipt, receiptText } from "../src/receipt.ts";
import type { DecisionRecord } from "../src/trace.ts";

// Policy 2.0.0's pool: strong is GPT-6.2 Sol on the Codex plan, cheap is Muse Ember 1.1 (free) on OpenRouter.
const NAMES: Record<string, string> = { strong: "gpt-6.2-sol", cheap: "meta/muse-ember-1.1:free" };
const REFS: Record<string, string> = {
	"mock/strong": "openai-codex/gpt-6.2-sol",
	"mock/cheap": "openrouter/meta/muse-ember-1.1:free",
};

function rename<T>(x: T): T {
	let s = JSON.stringify(x);
	for (const [k, v] of Object.entries(REFS)) s = s.split(k).join(v);
	s = s.replace(/(stayed on|tokens on|context on|Automatic retry: stayed on|compaction summary\):) (strong|cheap)\b/g, (_m, a: string, b: string) => `${a} ${NAMES[b]}`);
	return JSON.parse(s) as T;
}

const [file, which, flag] = process.argv.slice(2);
if (!file || !which) {
	console.error("usage: render-evidence.ts <trace.jsonl> <n,n,...> [--json]");
	process.exit(2);
}
if (which === "receipt") {
	const ev = readFileSync(file, "utf8")
		.split("\n")
		.filter(Boolean)
		.map((l) => JSON.parse(l) as { kind: string; data: Receipt })
		.filter((r) => r.kind === "receipt")
		.at(-1);
	if (ev) console.log(receiptText(rename(ev.data)));
	process.exit(0);
}
const wanted = new Set(which.split(",").map(Number));
const recs = readFileSync(file, "utf8")
	.split("\n")
	.filter(Boolean)
	.map((l) => JSON.parse(l) as DecisionRecord & { kind: string })
	.filter((r) => r.kind === "decision" && wanted.has(r.decision))
	.map(rename);
for (const r of recs) {
	if (flag === "--json") {
		const { engine_input: ei, engine_output: eo, estimate: e } = r;
		console.log(
			JSON.stringify({
				decision: r.decision,
				level: r.level,
				reason: r.reason,
				rule: r.rule,
				rules_fired: r.rules_fired,
				from_model: r.from_model,
				model: r.model,
				tier: r.tier,
				effort: r.effort,
				switched: r.switched,
				engine_output: eo ? { tier: eo.tier, confidence: eo.confidence, rationale: eo.rationale } : null,
				engine_input: ei
					? Object.fromEntries(
							Object.entries(ei).filter(([k]) =>
								["prefixTokens", "consecutiveFailedCommands", "failingTestRuns", "testRuns", "lastTestPassed", "callsWithoutProgress", "editsTotal", "phase", ...(r.level === "subtask" ? ["filesTouched"] : [])].includes(k),
							),
						)
					: null,
				estimate: { premium_usd: e.premium_usd, payback_calls: e.payback_calls, chosen_usd: e.chosen?.usd ?? null, chosen_cache_warm: e.chosen?.cacheWarm ?? null },
				cache_epoch: r.cache_epoch,
				spent_usd_before: r.spent_usd_before,
				actual: r.actual ? { cacheRead: r.actual.cacheRead, cacheWrite: r.actual.cacheWrite, output: r.actual.output, costUsd: Math.round(r.actual.costUsd * 1e6) / 1e6, stopReason: r.actual.stopReason } : null,
				check: r.check,
				...(r.subtask ? { subtask: r.subtask } : {}),
			}),
		);
	} else {
		console.log(explainDecision(r));
		console.log();
	}
}
