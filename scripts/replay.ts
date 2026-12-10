/**
 * Check a policy change against past runs.
 *
 *   node --experimental-strip-types scripts/replay.ts <policy.yaml> <trace.jsonl | dir>...
 *
 * For each session in the traces, replays the recorded call-level decisions in order: the same
 * features and the same engine advice, fed to `decide()` under the candidate policy, with router
 * state carried from one replayed decision to the next. Reports where the candidate policy would
 * have chosen a different model, which rules would fire, and the estimated cost of the replayed
 * path, repricing each call's reported token counts with a cache simulated along that path.
 *
 * With REPLAY_ENGINE=rules, decisions the rules engine advised are re-advised by the current
 * `src/engines/rules.ts` from the recorded features (to check an engine change too); task text in
 * traces is truncated, so hard-word counts can differ.
 *
 * Limits: the agent's later actions depended on the models that actually ran, so a replay can
 * only say what the candidate policy would have decided at the same points, not what would have
 * happened after. Costs are estimates. Task text and file lists in traces are truncated.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { CacheTracker, priceCall } from "../src/economics.ts";
import { decide, initialState, type RouterState } from "../src/policy/decide.ts";
import { RulesEngine } from "../src/engines/rules.ts";
import { loadPolicy } from "../src/policy/schema.ts";
import type { Pool } from "../src/pool.ts";
import type { DecisionRecord } from "../src/trace.ts";
import type { SessionFeatures, Tier } from "../src/types.ts";

const [policyPath, ...inputs] = process.argv.slice(2);
const reengine = process.env.REPLAY_ENGINE === "rules" ? new RulesEngine() : null;
if (!policyPath || inputs.length === 0) {
	console.error("usage: replay.ts <policy.yaml> <trace.jsonl | dir>...");
	process.exit(2);
}
const policy = loadPolicy(policyPath);

function files(p: string): string[] {
	return statSync(p).isDirectory()
		? readdirSync(p)
				.filter((f) => f.endsWith(".jsonl"))
				.map((f) => join(p, f))
		: [p];
}

/** Pi's catalog is not loaded offline, so the candidate policy must give each model's `price:`. */
function replayPool(): Pool {
	const pool = {} as Pool;
	for (const t of ["cheap", "mid", "strong"] as Tier[]) {
		const tm = policy.models[t];
		if (!tm) continue;
		const [provider, ...rest] = tm.model.split("/");
		const price = tm.price;
		if (!price) throw new Error(`replay: give models.${t}.price in ${policyPath} (catalog prices are not available offline)`);
		pool[t] = {
			tier: t,
			ref: tm.model,
			provider: provider!,
			id: rest.join("/"),
			price,
			cacheTtlSec: tm.cache_ttl_seconds ?? 300,
			effort: tm.effort,
			midConvoEffort: false,
		};
	}
	return pool;
}

const sessions = new Map<string, DecisionRecord[]>();
for (const input of inputs) {
	for (const f of files(input)) {
		for (const line of readFileSync(f, "utf8").split("\n")) {
			if (!line.trim()) continue;
			const r = JSON.parse(line) as DecisionRecord;
			if (r.kind !== "decision" || r.level !== "call") continue;
			const k = `${r.session}`;
			if (!sessions.has(k)) sessions.set(k, []);
			sessions.get(k)!.push(r);
		}
	}
}

let all = 0;
let changed = 0;
let actualCost = 0;
let replayCost = 0;
const ruleCounts = new Map<string, [number, number]>();
for (const [sid, recs] of sessions) {
	recs.sort((a, b) => a.decision - b.decision);
	const pool = replayPool();
	let state: RouterState = initialState();
	const cache = new CacheTracker();
	let spent = 0;
	const diffs: string[] = [];
	for (const r of recs) {
		if (!r.engine_input || !r.actual) continue;
		const t = Date.parse(r.ts);
		const f = { filesTouched: [], taskText: "", thinkingBlocksByModel: {}, ...r.engine_input } as SessionFeatures;
		const d = decide({
			policy,
			pool,
			features: f,
			advice: reengine && r.engine_output?.engine === "rules" ? reengine.suggest(f, state.tier) : r.engine_output,
			state,
			reason: r.reason as never,
			routingOff: false,
			spentUsd: spent,
			medianLatencySec: null,
			testRunsSoFar: f.testRuns ?? 0,
			cache,
			now: t,
		});
		state = d.nextState;
		const u = r.actual;
		const prompt = u.input + u.cacheRead + u.cacheWrite;
		const cached = cache.cachedTokens(d.model, prompt, t).cached;
		const cost = priceCall(d.model, prompt, cached, u.output);
		cache.recordCall(d.model.ref, prompt, t + (u.durationMs ?? 0));
		spent += cost;
		replayCost += cost;
		actualCost += u.costUsd;
		all++;
		const a = ruleCounts.get(r.rule) ?? [0, 0];
		a[0]++;
		ruleCounts.set(r.rule, a);
		const b = ruleCounts.get(d.rule) ?? [0, 0];
		b[1]++;
		ruleCounts.set(d.rule, b);
		if (d.model.ref !== r.model) {
			changed++;
			diffs.push(`  #${r.decision}: ran ${r.model} (${r.rule}) -> would run ${d.model.ref} (${d.rule}); outcome ${r.outcome ? (r.outcome.passed ? "pass" : "fail") : "unknown"}`);
		}
	}
	if (diffs.length) console.log(`session ${sid} (${recs[0]?.task ?? "?"}):\n${diffs.join("\n")}`);
}
console.log(`\n${all} decisions replayed under policy ${policy.version}; ${changed} would choose a different model.`);
console.log(`Reported cost of these calls: $${actualCost.toFixed(4)}. Replayed path, same tokens repriced (estimate): $${replayCost.toFixed(4)}.`);
console.log("Rule counts (recorded -> replayed):");
for (const [k, [a, b]] of [...ruleCounts].sort()) console.log(`  ${k.padEnd(28)} ${String(a).padStart(5)} -> ${b}`);
