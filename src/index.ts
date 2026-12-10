/**
 * routed-harness: a cache-aware model router for Pi.
 *
 * Level 1 (between LLM calls): a virtual model `router/auto`. Pi calls its `route()` before every
 * request; the router reads the transcript, asks the engine for advice, lets the policy decide,
 * prices the stay/switch choice, and returns the physical model and effort. Pi's own context
 * management is untouched: the router never rewrites the request.
 *
 * Level 2 (sub-tasks): a `delegate_subtask` tool that runs a fresh Pi process with a written spec
 * on a model the policy picks. The child starts with a cold cache, so switching there is cheap.
 *
 * Off switch: `/route off` (or PI_ROUTER=off) pins Pi to the policy's pinned model with
 * pi.setModel(); `route()` is then never called. `/route on` selects router/auto again.
 */
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { CacheTracker, estimateCall, switchEconomics } from "./economics.ts";
import { LlmEngine } from "./engines/llm.ts";
import { LogisticEngine } from "./engines/logistic.ts";
import { RulesEngine } from "./engines/rules.ts";
import { explainRecent } from "./explain.ts";
import { type AnyMessage, extractFeatures } from "./features.ts";
import { decide, initialState, type RouteReason, type RouterState } from "./policy/decide.ts";
import { loadPolicy, type Policy } from "./policy/schema.ts";
import { type Pool, resolvePool, tierOfModel } from "./pool.ts";
import { buildReceipt, type CallRow, median, type Receipt, receiptText } from "./receipt.ts";
import { renderSpec, runChild, type SubtaskSpec } from "./subtask.ts";
import { checkEstimate, type DecisionRecord, type EventRecord, featuresForTrace, TRACE_SCHEMA, TraceWriter } from "./trace.ts";
import type { Engine, ReportedUsage, Tier } from "./types.ts";

export const ROUTER_PROVIDER = "router";
export const ROUTER_ID = "auto";
const PKG_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

interface Runtime {
	sessionId: string;
	trace: TraceWriter;
	cache: CacheTracker;
	pool: Pool | null;
	pending: DecisionRecord[];
	records: DecisionRecord[];
	rows: CallRow[];
	decisions: number;
	switches: number;
	lastReceipt: Receipt | null;
	/** Pi's own cache refreshes, which bypass route(): count and Pi's estimated cost. */
	warms: number;
	warmCostEst: number;
}

function env(name: string): string | undefined {
	const v = process.env[name];
	return v && v.trim() ? v.trim() : undefined;
}

export default function routedHarness(pi: ExtensionAPI) {
	const policyPath = env("PI_ROUTER_POLICY") ?? join(PKG_DIR, "policy", "policy.yaml");
	const policy: Policy = loadPolicy(policyPath);
	const traceDir = env("PI_ROUTER_TRACE_DIR") ?? join(homedir(), ".pi", "router", "traces");
	const taskId = env("PI_ROUTER_TASK_ID") ?? null;
	let routingOff = env("PI_ROUTER") === "off";
	let engineName = env("PI_ROUTER_ENGINE") ?? "rules";
	let rt: Runtime | null = null;
	let lastCtx: ExtensionContext | null = null;

	const weightsPath = env("PI_ROUTER_LOGISTIC_WEIGHTS") ?? join(PKG_DIR, "src", "engines", "logistic-weights.json");

	function makeEngine(name: string, ctx: ExtensionContext | null): Engine {
		if (name === "rules") return new RulesEngine();
		if (name === "logistic") return LogisticEngine.fromFile(weightsPath);
		if (name === "llm") {
			const ref = env("PI_ROUTER_DECISION_MODEL") ?? policy.models.cheap!.model;
			const [prov, ...rest] = ref.split("/");
			return new LlmEngine(async (prompt, signal) => {
				const c = ctx ?? lastCtx;
				const m = c?.modelRegistry.find(prov!, rest.join("/"));
				if (!c || !m) throw new Error(`decision model ${ref} unavailable`);
				const msg = await c.modelRegistry.complete(m, { messages: [{ role: "user", content: prompt, timestamp: Date.now() }] }, { signal } as never);
				// The decision call is billed too: record it so the receipt includes it.
				pi.appendUsage({ kind: "router-decision", provider: msg.provider, model: msg.model, usage: msg.usage, note: "llm engine" });
				return msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
			}, ref);
		}
		throw new Error(`router: unknown engine "${name}" (rules, logistic, llm)`);
	}
	let engine: Engine = makeEngine(engineName, null);

	function runtime(ctx: ExtensionContext): Runtime {
		lastCtx = ctx;
		const sid = ctx.sessionManager.getSessionId();
		if (!rt || rt.sessionId !== sid) {
			rt = {
				sessionId: sid,
				trace: new TraceWriter(traceDir, sid),
				cache: new CacheTracker(),
				pool: null,
				pending: [],
				records: [],
				rows: [],
				decisions: 0,
				switches: 0,
				lastReceipt: null,
				warms: 0,
				warmCostEst: 0,
			};
		}
		return rt;
	}

	function pool(ctx: ExtensionContext): Pool {
		const r = runtime(ctx);
		if (!r.pool) r.pool = resolvePool(policy, (p, id) => ctx.modelRegistry.find(p, id) as never);
		return r.pool;
	}

	function event(r: Runtime, kind: EventRecord["kind"], data: Record<string, unknown>): void {
		r.trace.write({ schema: TRACE_SCHEMA, kind, ts: new Date().toISOString(), session: r.sessionId, task: taskId, data });
	}

	function spent(r: Runtime): number {
		return r.rows.reduce((s, x) => s + x.costUsd, 0);
	}

	/**
	 * Cost of a response at list price. Pi prices most responses from its catalog (list price, with
	 * long-context tiers); OpenRouter reports its own price instead ($0 on a free model), so those
	 * are repriced from the reported tokens at the pool model's policy price. Every dollar figure the
	 * router shows (receipt, budget, checks) uses this, so a free model and a plan-billed model are
	 * measured the same way. The provider's own figure is kept in providerCostUsd.
	 */
	function listPriceUsd(ctx: ExtensionContext, ref: string, u: { input: number; output: number; cacheRead: number; cacheWrite: number }, piCost: number, fromProvider: boolean): number {
		if (!fromProvider) return piCost;
		const m = Object.values(pool(ctx)).find((x) => x?.ref === ref);
		if (!m) return piCost;
		return (u.input * m.price.input + u.cacheRead * m.price.cacheRead + u.cacheWrite * m.price.cacheWrite + u.output * m.price.output) / 1e6;
	}

	/** Write a pending decision whose response never arrived (aborted, or a direct request). */
	function flushPending(r: Runtime): void {
		for (const rec of r.pending.splice(0)) {
			r.trace.write(rec);
			r.records.push(rec);
		}
	}

	// ── Level 1: route every LLM call ─────────────────────────────────────────
	pi.registerVirtualModel<RouterState>({
		provider: ROUTER_PROVIDER,
		id: ROUTER_ID,
		name: "Router (auto)",
		thinkingLevels: ["medium"],
		contextWindow: 200_000,
		maxTokens: 64_000,
		async route(request, ctx) {
			const r = runtime(ctx);
			const pl = pool(ctx);
			const reason = request.reason as RouteReason;
			const messages = request.messages as unknown as AnyMessage[];
			const features = extractFeatures(messages);
			const now = Date.now();

			const state: RouterState = request.state ? { ...request.state } : initialState();
			// The model that actually answered last is the current one, whatever the state says
			// (routing may have been off, or the user may have picked a model by hand).
			if (request.previous) {
				const prevRef = `${request.previous.model.provider}/${request.previous.model.id}`;
				const t = tierOfModel(pl, prevRef);
				state.tier = t;
				state.model = t ? prevRef : null;
			}
			const failedTier = request.failed ? tierOfModel(pl, `${request.failed.model.provider}/${request.failed.model.id}`) : null;

			const advice = reason === "user" || reason === "continuation" ? await engine.suggest(features, state.tier, request.signal) : null;
			const recent = r.rows.filter((x) => x.level === "call" && x.durationMs !== null).slice(-5);
			const d = decide({
				policy,
				pool: pl,
				features,
				advice,
				state,
				reason,
				routingOff: false,
				spentUsd: spent(r),
				medianLatencySec: recent.length >= 3 ? median(recent.map((x) => x.durationMs! / 1000)) : null,
				testRunsSoFar: features.testRuns,
				cache: r.cache,
				now,
				failedTier,
			});

			const physical = ctx.modelRegistry.find(d.model.provider, d.model.id);
			if (!physical) throw new Error(`router: ${d.model.ref} is not in Pi's catalog`);

			flushPending(r); // a previous decision with no response (aborted or direct)
			if (reason !== "direct") {
				r.decisions++;
				if (d.switched) r.switches++;
			}
			const chosen = d.switched || !d.fromModel ? d.economics.switch : d.economics.stay;
			r.pending.push({
				schema: TRACE_SCHEMA,
				kind: "decision",
				ts: new Date(now).toISOString(),
				session: r.sessionId,
				task: taskId,
				decision: r.decisions,
				level: "call",
				reason,
				policy_version: policy.version,
				engine: advice ? engine.name : null,
				engine_input: advice ? featuresForTrace(features) : null,
				engine_output: advice,
				rule: d.rule,
				rules_fired: d.rulesFired,
				from_model: d.fromModel,
				model: d.model.ref,
				tier: d.tier,
				effort: d.effort,
				switched: d.switched,
				estimate: {
					stay: d.economics.stay,
					switch: d.economics.switch,
					premium_usd: d.economics.premiumUsd,
					steady_saving_usd: d.economics.steadySavingUsd,
					payback_calls: d.economics.paybackCalls,
					chosen: chosen ?? estimateCall(d.model, features.prefixTokens, features.avgOutputTokens, r.cache, now),
				},
				loses: d.loses,
				cache_epoch: r.cache.currentEpoch,
				cache_state: r.cache.snapshot(),
				spent_usd_before: Math.round(spent(r) * 1e6) / 1e6,
				explanation: d.explanation,
				actual: null,
				check: null,
				outcome: null,
			});
			return { model: physical, thinkingLevel: d.effort, state: reason === "direct" ? undefined : d.nextState };
		},
	});

	// Reported usage: close the pending decision and update the cache model.
	pi.on("message_end", async (ev, ctx) => {
		const m = ev.message as unknown as AnyMessage & { role: string };
		if (m.role !== "assistant") return;
		const a = ev.message as unknown as {
			provider: string;
			model: string;
			usage: { input: number; output: number; cacheRead: number; cacheWrite: number; cost: { total: number; totalFromProvider?: boolean } };
			timestamp: number;
			durationMs?: number;
			stopReason: string;
		};
		const r = runtime(ctx);
		const ref = `${a.provider}/${a.model}`;
		const prompt = a.usage.input + a.usage.cacheRead + a.usage.cacheWrite;
		const end = a.timestamp + (a.durationMs ?? 0);
		if (prompt > 0) r.cache.recordCall(ref, prompt, end || Date.now());
		const fromProvider = a.usage.cost?.totalFromProvider === true;
		const costUsd = listPriceUsd(ctx, ref, a.usage, a.usage.cost?.total ?? 0, fromProvider);
		r.rows.push({
			model: ref,
			input: a.usage.input,
			output: a.usage.output,
			cacheRead: a.usage.cacheRead,
			cacheWrite: a.usage.cacheWrite,
			costUsd,
			startedAt: a.timestamp,
			durationMs: a.durationMs ?? null,
			epoch: r.cache.currentEpoch,
			level: "call",
		});
		const i = r.pending.findIndex((p) => p.model === ref);
		if (i < 0) return;
		const [rec] = r.pending.splice(i, 1);
		const actual: ReportedUsage = {
			input: a.usage.input,
			output: a.usage.output,
			cacheRead: a.usage.cacheRead,
			cacheWrite: a.usage.cacheWrite,
			costUsd,
			costFromProvider: fromProvider,
			providerCostUsd: fromProvider ? (a.usage.cost?.total ?? 0) : null,
			durationMs: a.durationMs ?? null,
			model: ref,
			stopReason: a.stopReason,
		};
		rec!.actual = actual;
		rec!.check = checkEstimate(rec!.estimate.chosen, actual);
		r.trace.write(rec!);
		r.records.push(rec!);
	});

	// Compaction rewrites the prefix: every cache is cold afterwards.
	pi.on("session_compact", async (ev, ctx) => {
		const r = runtime(ctx);
		r.cache.reset("compaction", Date.now());
		event(r, "cache_reset", { reason: "compaction", trigger: ev.reason, fromExtension: ev.fromExtension, epoch: r.cache.currentEpoch });
	});
	pi.on("session_tree", async (_ev, ctx) => {
		const r = runtime(ctx);
		r.cache.reset("tree_navigation", Date.now());
		event(r, "cache_reset", { reason: "tree_navigation", epoch: r.cache.currentEpoch });
	});

	// Pi keeps idle and in-run prompt caches warm by re-sending the last request straight to the
	// physical model that served it. That bypasses route(), so record it here: the refreshed
	// cache stays warm in the tracker, and the receipt shows the refreshes and Pi's cost estimate.
	pi.on("cache_warming_decision", async (ev, ctx) => {
		const r = runtime(ctx);
		const last = r.rows.filter((x) => x.level === "call").at(-1);
		if (!last) return;
		const w = ev as unknown as { warmCost: number; missCost: number; continuationProbability: number; action: string };
		event(r, "cache_warm", {
			model: last.model,
			action: w.action,
			warm_cost_usd: w.warmCost,
			miss_cost_usd: w.missCost,
			continuation_probability: w.continuationProbability,
		});
		if (w.action === "warm") {
			r.cache.recordCall(last.model, last.input + last.cacheRead + last.cacheWrite, Date.now());
			r.warms++;
			r.warmCostEst += w.warmCost;
		}
	});

	pi.on("session_start", async (ev, ctx) => {
		const r = runtime(ctx);
		event(r, "session_start", {
			reason: ev.reason,
			policy: policyPath,
			policy_version: policy.version,
			engine: engine.name,
			engine_uses_llm: engine.usesLlm,
			routing_off: routingOff,
			model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : null,
			pi_version: env("PI_ROUTER_PI_VERSION") ?? null,
			harbor_version: env("PI_ROUTER_HARBOR_VERSION") ?? null,
			adapter: env("PI_ROUTER_ADAPTER") ?? null,
			cwd: ctx.cwd,
		});
		if (routingOff) await pinModel(ctx);
	});

	pi.on("session_shutdown", async (_ev, ctx) => {
		if (rt && rt.sessionId === ctx.sessionManager.getSessionId()) flushPending(rt);
	});

	// The receipt, at the end of each task (when Pi is idle and will not continue on its own).
	pi.on("agent_settled", async (_ev, ctx) => {
		const r = runtime(ctx);
		flushPending(r);
		if (r.rows.length === 0) return;
		const pl = pool(ctx);
		const receipt = buildReceipt(r.rows, r.switches, pl[policy.pinned]!, { count: r.warms, estCostUsd: r.warmCostEst });
		r.lastReceipt = receipt;
		event(r, "receipt", receipt as unknown as Record<string, unknown>);
		pi.appendEntry("router-receipt", receipt);
		const text = receiptText(receipt);
		if (ctx.hasUI) ctx.ui.notify(text, "info");
		else process.stderr.write(`${text}\n`);
	});

	async function pinModel(ctx: ExtensionContext): Promise<boolean> {
		const pinned = pool(ctx)[policy.pinned]!;
		const m = ctx.modelRegistry.find(pinned.provider, pinned.id);
		return m ? pi.setModel(m) : false;
	}

	// ── The engineer's controls ───────────────────────────────────────────────
	pi.registerCommand("route", {
		description: "Explain recent routing decisions; /route off|on|receipt|status|engine <rules|logistic|llm>",
		handler: async (args, ctx) => {
			const r = runtime(ctx);
			const [cmd, arg] = (args ?? "").trim().split(/\s+/);
			if (cmd === "off") {
				routingOff = true;
				const ok = await pinModel(ctx);
				event(r, "routing_toggle", { routing: "off", pinned: policy.models[policy.pinned]!.model, ok });
				ctx.ui.notify(ok ? `Routing off. Pinned to ${policy.models[policy.pinned]!.model}.` : "Routing off, but the pinned model has no credentials.", ok ? "info" : "error");
				return;
			}
			if (cmd === "on") {
				routingOff = false;
				const v = ctx.modelRegistry.find(ROUTER_PROVIDER, ROUTER_ID);
				const ok = v ? await pi.setModel(v) : false;
				event(r, "routing_toggle", { routing: "on", ok });
				ctx.ui.notify(ok ? "Routing on (router/auto)." : "Could not select router/auto.", ok ? "info" : "error");
				return;
			}
			if (cmd === "engine") {
				try {
					engine = makeEngine(arg ?? "", ctx);
					engineName = engine.name;
					event(r, "note", { engine_changed: engineName });
					ctx.ui.notify(`Engine: ${engineName}. The policy is unchanged.`, "info");
				} catch (e) {
					ctx.ui.notify((e as Error).message, "error");
				}
				return;
			}
			if (cmd === "receipt") {
				const pl = pool(ctx);
				const rec = r.rows.length ? buildReceipt(r.rows, r.switches, pl[policy.pinned]!, { count: r.warms, estCostUsd: r.warmCostEst }) : null;
				ctx.ui.notify(rec ? receiptText(rec) : "No calls yet.", "info");
				return;
			}
			if (cmd === "status") {
				const last = r.records.at(-1);
				ctx.ui.notify(
					[
						`Routing: ${routingOff ? "OFF (pinned)" : "on"}   engine: ${engine.name}   policy ${policy.version}`,
						`Current: ${last ? `${last.model} (${last.tier}, effort ${last.effort})` : "no decision yet"}`,
						`Decisions: ${r.decisions}   switches: ${r.switches}   spent: $${spent(r).toFixed(4)} of $${policy.budget.max_cost_per_task_usd.toFixed(2)}`,
						`Trace: ${r.trace.path}`,
					].join("\n"),
					"info",
				);
				return;
			}
			const n = cmd && /^\d+$/.test(cmd) ? Number(cmd) : 5;
			flushPending(r);
			ctx.ui.notify(explainRecent(r.records, n), "info");
		},
	});

	// ── Level 2: sub-tasks in a fresh context ─────────────────────────────────
	if (policy.subtasks.enabled) {
		pi.registerTool({
			name: "delegate_subtask",
			label: "Delegate sub-task",
			description:
				"Hand a self-contained piece of work (for example: write a test for a known function, apply one mechanical change across files, investigate one question) to a fresh agent that does not see this conversation. Write a complete spec: the child knows only what you put in it. Returns the child's report.",
			parameters: Type.Object({
				title: Type.String({ description: "Short name for the sub-task" }),
				goal: Type.String({ description: "What the sub-task must achieve" }),
				known: Type.String({ description: "What you already know that the child needs: findings, file locations, decisions made" }),
				files: Type.Array(Type.String(), { description: "Files the child should look at or change" }),
				constraints: Type.String({ description: "What the child must not do" }),
				acceptance: Type.String({ description: "How the child can check it is done (command to run, expected result)" }),
			}),
			async execute(_id, params, signal, _onUpdate, ctx) {
				const r = runtime(ctx);
				const pl = pool(ctx);
				const spec: SubtaskSpec = params as SubtaskSpec;
				const prompt = renderSpec(spec);
				const sf = extractFeatures([{ role: "user", content: prompt }]);
				sf.filesTouched = [...spec.files];
				const advice = await engine.suggest(sf, null, signal);
				const fresh = new CacheTracker();
				const d = decide({
					policy,
					pool: pl,
					features: sf,
					advice,
					state: initialState(),
					reason: "user",
					routingOff,
					spentUsd: spent(r),
					medianLatencySec: null,
					testRunsSoFar: 0,
					cache: fresh,
					now: Date.now(),
				});
				let tier: Tier = d.tier;
				const rules = [...d.rulesFired];
				const order = ["cheap", "mid", "strong"];
				if (order.indexOf(tier) > order.indexOf(policy.subtasks.max_tier)) {
					tier = policy.subtasks.max_tier;
					rules.push("subtask_max_tier");
				}
				const target = pl[tier]!;
				// Compare: doing it inline on the parent's current model (warm) vs the child (cold, small prefix).
				const parentRef = r.records.at(-1)?.model ?? null;
				const parentModel = parentRef ? Object.values(pl).find((m) => m?.ref === parentRef) ?? null : null;
				const parentPrefix = r.rows.filter((x) => x.level === "call").at(-1);
				const prefixParent = parentPrefix ? parentPrefix.input + parentPrefix.cacheRead + parentPrefix.cacheWrite : 0;
				const SYSTEM_OVERHEAD = 3000; // Pi's system prompt and tool declarations, approximately
				const childPrefix = sf.prefixTokens + SYSTEM_OVERHEAD;
				const inline = parentModel ? estimateCall(parentModel, prefixParent + sf.prefixTokens, 600, r.cache, Date.now()) : null;
				const child = switchEconomics(null, target, childPrefix, 600, 600, fresh, Date.now()).switch;

				const started = Date.now();
				const res = await runChild({ modelRef: target.ref, effort: target.effort, prompt, cwd: ctx.cwd, timeoutSec: policy.subtasks.timeout_seconds, signal });
				const childFromProvider = res.rows.some((x) => x.fromProvider);
				const childProviderUsd = childFromProvider ? res.rows.filter((x) => x.fromProvider).reduce((s, x) => s + x.costUsd, 0) : null;
				for (const row of res.rows) {
					row.costUsd = listPriceUsd(ctx, row.model, row, row.costUsd, row.fromProvider);
					const rowModel = Object.values(pl).find((x) => x?.ref === row.model) ?? target;
					const split =
						!row.fromProvider && row.costSplit
							? row.costSplit
							: {
									input: (row.input * rowModel.price.input) / 1e6,
									output: (row.output * rowModel.price.output) / 1e6,
									cacheRead: (row.cacheRead * rowModel.price.cacheRead) / 1e6,
									cacheWrite: (row.cacheWrite * rowModel.price.cacheWrite) / 1e6,
								};
					r.rows.push({
						model: row.model,
						input: row.input,
						output: row.output,
						cacheRead: row.cacheRead,
						cacheWrite: row.cacheWrite,
						costUsd: row.costUsd,
						startedAt: row.timestamp,
						durationMs: row.durationMs,
						epoch: -1,
						level: "subtask",
					});
					pi.appendUsage({
						kind: "subagent",
						provider: row.provider,
						model: row.model.slice(row.provider.length + 1),
						usage: {
							input: row.input,
							output: row.output,
							cacheRead: row.cacheRead,
							cacheWrite: row.cacheWrite,
							totalTokens: row.input + row.output + row.cacheRead + row.cacheWrite,
							cost: { ...split, total: row.costUsd },
						},
						note: spec.title,
					});
				}
				const first = res.rows[0];
				const total = res.rows.reduce((s, x) => s + x.costUsd, 0);
				const actual: ReportedUsage | null = first
					? {
							input: res.rows.reduce((s, x) => s + x.input, 0),
							output: res.rows.reduce((s, x) => s + x.output, 0),
							cacheRead: res.rows.reduce((s, x) => s + x.cacheRead, 0),
							cacheWrite: res.rows.reduce((s, x) => s + x.cacheWrite, 0),
							costUsd: total,
							costFromProvider: childFromProvider,
							providerCostUsd: childProviderUsd,
							durationMs: Date.now() - started,
							model: target.ref,
							stopReason: res.exit,
						}
					: null;
				r.decisions++;
				const rec: DecisionRecord = {
					schema: TRACE_SCHEMA,
					kind: "decision",
					ts: new Date(started).toISOString(),
					session: r.sessionId,
					task: taskId,
					decision: r.decisions,
					level: "subtask",
					reason: "subtask",
					policy_version: policy.version,
					engine: engine.name,
					engine_input: featuresForTrace(sf),
					engine_output: advice,
					rule: rules.at(-1) === "subtask_max_tier" ? "subtask_max_tier" : d.rule,
					rules_fired: rules,
					from_model: parentRef,
					model: target.ref,
					tier,
					effort: target.effort,
					switched: parentRef !== target.ref,
					estimate: { stay: inline, switch: child, premium_usd: inline && child ? child.usd - inline.usd : null, steady_saving_usd: null, payback_calls: null, chosen: child },
					loses: {
						cacheTokens: 0,
						thinkingBlocks: 0,
						notes: ["the child sees only the spec, not this conversation", "the parent's cache is untouched; the child starts cold"],
					},
					cache_epoch: r.cache.currentEpoch,
					cache_state: r.cache.snapshot(),
					spent_usd_before: Math.round((spent(r) - total) * 1e6) / 1e6,
					explanation: `Sub-task "${spec.title}" ran in a fresh context on ${target.id}. ${d.explanation}`,
					actual,
					check: first ? checkEstimate(child, { ...actual!, input: first.input, cacheRead: first.cacheRead, cacheWrite: first.cacheWrite, output: first.output, costUsd: first.costUsd }) : null,
					outcome: null,
					subtask: { title: spec.title, spec_chars: prompt.length, exit: res.exit, turns: res.turns, ...(res.exit !== "completed" ? { stderr_tail: res.stderr.slice(-400) } : {}) },
				};
				r.trace.write(rec);
				r.records.push(rec);
				const report = res.finalText || `(no report; exit ${res.exit})${res.stderr ? `\n${res.stderr.slice(-1500)}` : ""}`;
				return {
					content: [{ type: "text", text: `Sub-task "${spec.title}" (${target.id}, ${res.turns} calls, $${total.toFixed(4)}, ${res.exit}):\n\n${report}` }],
					details: { model: target.ref, exit: res.exit, turns: res.turns, costUsd: total },
					isError: res.exit !== "completed",
				};
			},
		});
	}

}
