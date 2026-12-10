/**
 * The policy. Takes an engine's advice and the session's state and makes the decision.
 *
 * Order of rules (each later rule can override an earlier one; the trace lists every rule that
 * fired and names the one that settled the outcome):
 *
 *   1. routing_off           routing switched off: pinned model, nothing else applies
 *   2. direct_request        requests outside the agent loop (compaction summaries): summary tier
 *   3. retry_same_model      automatic retries stay on the model that failed
 *   4. engine_advice         start from the engine's tier
 *      low_confidence_hold   an unsure engine cannot move work to a cheaper model
 *      start_tier            an unsure engine on the first call: policy start tier
 *   5. step_up_*             run signals raise the tier (or the effort first)
 *      active_step_up        an active step-up holds its tier until step-down
 *   6. step_down_quiet       a step-up expires after quiet calls
 *   7. sensitive_floor       touched sensitive paths: never below the floor
 *   8. budget_exceeded       over budget: cheapest tier the floor allows
 *   9. no_switch_*           hysteresis, switch cap and payback gate can veto a change
 *  10. latency_lower_effort  slow calls: one step less effort
 *
 * Floors and the budget are applied after the engine's answer, so no engine output — and so no
 * text in the task — can take a call below a floor.
 */
import { switchEconomics, type CacheTracker } from "../economics.ts";
import {
	type Advice,
	type Effort,
	EFFORT_ORDER,
	effortRank,
	maxTier,
	type PoolModel,
	type SessionFeatures,
	type SwitchEconomics,
	type Tier,
	tierRank,
} from "../types.ts";
import { pathMatches } from "./glob.ts";
import { availableTiers, type Policy, snapTier, snapTierDown, tierUp } from "./schema.ts";

/** Router state, stored by Pi on the session branch between calls. JSON only. */
export interface RouterState {
	tier: Tier | null;
	model: string | null;
	effort: Effort | null;
	switches: number;
	callsSinceSwitch: number;
	floor: Tier | null;
	floorPaths: string[];
	stepUp: null | {
		tier: Tier;
		baseTier: Tier;
		kinds: string[];
		sinceCall: number;
		quietCalls: number;
		effortOnly: boolean;
		testsAtStart: number;
	};
	decisions: number;
}

export function initialState(): RouterState {
	return { tier: null, model: null, effort: null, switches: 0, callsSinceSwitch: 0, floor: null, floorPaths: [], stepUp: null, decisions: 0 };
}

export type RouteReason = "user" | "continuation" | "retry" | "direct";

export interface DecideInput {
	policy: Policy;
	pool: Record<Tier, PoolModel | undefined>;
	features: SessionFeatures;
	advice: Advice | null;
	state: RouterState;
	reason: RouteReason;
	routingOff: boolean;
	spentUsd: number;
	/** Median seconds per call over the recent calls, or null. */
	medianLatencySec: number | null;
	/** Test runs seen so far (pass or fail), used by the step-down rule. */
	testRunsSoFar: number;
	cache: CacheTracker;
	now: number;
	/** For retries: the tier of the model that failed. */
	failedTier?: Tier | null;
}

export interface Decision {
	tier: Tier;
	model: PoolModel;
	effort: Effort;
	/** The rule that settled the outcome. */
	rule: string;
	rulesFired: string[];
	switched: boolean;
	fromModel: string | null;
	economics: SwitchEconomics;
	/** What this switch gives up. Empty when not switching. */
	loses: { cacheTokens: number; thinkingBlocks: number; notes: string[] };
	explanation: string;
	nextState: RouterState;
}

interface Trigger {
	kind: string;
	toStrong: boolean;
	detail: string;
}

function activeTriggers(p: Policy, f: SessionFeatures): Trigger[] {
	const t: Trigger[] = [];
	if (f.failingTestRuns >= p.step_up.failing_test_runs) {
		t.push({ kind: "failing_tests", toStrong: true, detail: `${f.failingTestRuns} failing test runs since the last pass` });
	}
	if (f.consecutiveFailedCommands >= p.step_up.failed_commands_in_a_row) {
		t.push({ kind: "failed_commands", toStrong: false, detail: `${f.consecutiveFailedCommands} failed commands in a row` });
	}
	if (f.sameFileEditsMax >= p.step_up.same_file_edits) {
		t.push({ kind: "same_file_edits", toStrong: false, detail: `${f.hotFile} edited ${f.sameFileEditsMax} times` });
	}
	const noProgressLimit = f.editsTotal > 0 ? p.step_up.calls_without_progress : p.step_up.calls_without_progress_before_edit;
	if (f.callsWithoutProgress >= noProgressLimit) {
		t.push({ kind: "no_progress", toStrong: false, detail: `${f.callsWithoutProgress} calls without progress` });
	}
	return t;
}

function sensitiveFloor(p: Policy, f: SessionFeatures): { floor: Tier | null; paths: string[] } {
	let floor: Tier | null = null;
	const paths: string[] = [];
	// Paths the session actually touched.
	for (const path of f.filesTouched) {
		for (const s of p.sensitive_paths) {
			if (pathMatches(s.pattern, path)) {
				floor = floor ? maxTier(floor, s.min_tier) : s.min_tier;
				paths.push(path);
			}
		}
	}
	// Paths named in the task. The task text may only raise the floor, never lower it.
	for (const tok of f.taskText.split(/[\s'"`,;:()<>]+/)) {
		if (!tok.includes("/")) continue;
		for (const s of p.sensitive_paths) {
			if (pathMatches(s.pattern, tok)) {
				floor = floor ? maxTier(floor, s.min_tier) : s.min_tier;
				paths.push(`task:${tok}`);
			}
		}
	}
	return { floor, paths: [...new Set(paths)] };
}

function clampEffort(e: Effort, delta: number): Effort {
	const i = Math.max(1, Math.min(EFFORT_ORDER.length - 1, effortRank(e) + delta));
	return EFFORT_ORDER[i]!;
}

function model(p: DecideInput, t: Tier): PoolModel {
	const m = p.pool[snapTier(p.policy, t)];
	if (!m) throw new Error(`no model for tier ${t}`);
	return m;
}

export function decide(input: DecideInput): Decision {
	const { policy: p, features: f, advice, reason } = input;
	const prev = input.state;
	const st: RouterState = JSON.parse(JSON.stringify(prev));
	const fired: string[] = [];
	let rule = "";
	const notes: string[] = [];
	const currentTier = prev.tier;
	const currentModel = currentTier ? model(input, currentTier) : null;

	const finish = (tier: Tier, effort: Effort, settledBy: string, why: string): Decision => {
		const m = model(input, tier);
		const switched = !!currentModel && currentModel.ref !== m.ref;
		const econ = switchEconomics(currentModel, m, f.prefixTokens, f.avgOutputTokens, Math.max(200, f.newTokens), input.cache, input.now);
		let lostThinking = 0;
		if (switched) for (const [k, n] of Object.entries(f.thinkingBlocksByModel)) if (k !== m.ref) lostThinking += n;
		const loses = switched
			? {
					cacheTokens: econ.stay?.cachedTokens ?? 0,
					thinkingBlocks: lostThinking,
					notes: [
						...(econ.stay?.cacheWarm ? [`leaves ${econ.stay.cachedTokens} warm cached tokens on ${currentModel!.id}`] : []),
						...(lostThinking > 0 ? [`${lostThinking} thinking blocks from other models are not replayed to ${m.id}`] : []),
						...(currentModel && currentModel.provider !== m.provider ? [`provider changes ${currentModel.provider} -> ${m.provider}: tool-call and reasoning formats are re-serialised`] : []),
						...notes,
					],
				}
			: { cacheTokens: 0, thinkingBlocks: 0, notes };
		if (reason !== "direct") {
			if (switched) {
				st.switches++;
				st.callsSinceSwitch = 0;
			} else st.callsSinceSwitch++;
			st.tier = tier;
			st.model = m.ref;
			st.effort = effort;
			st.decisions++;
		}
		return {
			tier,
			model: m,
			effort,
			rule: settledBy,
			rulesFired: fired,
			switched: reason !== "direct" && switched,
			fromModel: currentModel?.ref ?? null,
			economics: econ,
			loses,
			explanation: why,
			nextState: reason === "direct" ? prev : st,
		};
	};

	// 1. Off switch.
	if (input.routingOff) {
		fired.push("routing_off");
		const t = p.pinned;
		return finish(t, p.models[t]!.effort, "routing_off", `Routing is off: pinned to ${model(input, t).id}.`);
	}

	// 2. Requests outside the agent loop.
	if (reason === "direct") {
		fired.push("direct_request");
		const t = p.compaction.summary_tier;
		return finish(t, p.models[t]!.effort, "direct_request", `Request outside the agent loop (e.g. a compaction summary): ${model(input, t).id}.`);
	}

	// 3. Retries stay on the model that failed, so its cache and thinking signatures stay valid.
	if (reason === "retry" && (input.failedTier ?? currentTier)) {
		fired.push("retry_same_model");
		const t = (input.failedTier ?? currentTier)!;
		return finish(t, prev.effort ?? p.models[t]!.effort, "retry_same_model", `Automatic retry: stayed on ${model(input, t).id}.`);
	}

	// 4. Engine advice.
	let tier: Tier;
	let why: string;
	if (advice) {
		tier = p.missing_tier_advice === "down" ? snapTierDown(p, advice.tier) : snapTier(p, advice.tier);
		fired.push("engine_advice");
		rule = "engine_advice";
		why = `Engine "${advice.engine}" suggested ${advice.tier} (confidence ${advice.confidence.toFixed(2)}: ${advice.rationale}).`;
		const lowConf = advice.confidence < p.no_switch.min_confidence_to_step_down;
		if (lowConf && currentTier && tierRank(tier) < tierRank(currentTier)) {
			fired.push("low_confidence_hold");
			rule = "low_confidence_hold";
			why += ` Too unsure to move to a cheaper model; kept ${currentTier}.`;
			tier = currentTier;
		} else if (lowConf && !currentTier && tier !== snapTier(p, p.start_tier)) {
			// On a first call the policy, not an unsure engine, picks the tier: the start tier,
			// whether that is above or below the advice. Floors still apply after this.
			fired.push("start_tier");
			rule = "start_tier";
			why += ` Too unsure to choose the first model; used the policy start tier ${snapTier(p, p.start_tier)}.`;
			tier = snapTier(p, p.start_tier);
		}
	} else {
		tier = currentTier ?? p.start_tier;
		fired.push("start_tier");
		rule = "start_tier";
		why = "No engine advice.";
	}

	// 5. Step-up and step-down from run signals.
	let effortTrouble: string | null = null;
	const triggers = activeTriggers(p, f);
	if (triggers.length > 0) {
		const base = st.stepUp?.baseTier ?? currentTier ?? tier;
		const kinds = [...new Set([...(st.stepUp?.kinds ?? []), ...triggers.map((t) => t.kind)])];
		const target = triggers.some((t) => t.toStrong) ? snapTier(p, "strong") : tierUp(p, base, kinds.length);
		const isNew = !st.stepUp || kinds.length > st.stepUp.kinds.length || tierRank(target) > tierRank(st.stepUp.tier);
		// One step in the pool's own tiers (a pool without mid steps from cheap straight to strong).
		const single = availableTiers(p).indexOf(target) - availableTiers(p).indexOf(snapTier(p, base)) === 1 && !triggers.some((t) => t.toStrong);
		const cur = currentModel;
		const curWarm = cur ? input.cache.cachedTokens(cur, f.prefixTokens, input.now).warm : false;
		if (
			isNew &&
			!st.stepUp &&
			single &&
			p.step_up.raise_effort_first &&
			cur &&
			cur.midConvoEffort &&
			curWarm &&
			effortRank(prev.effort ?? cur.effort) < effortRank("xhigh")
		) {
			// Raise effort on the current model first: keeps its cache.
			st.stepUp = { tier: currentTier!, baseTier: base, kinds, sinceCall: f.callIndex, quietCalls: 0, effortOnly: true, testsAtStart: input.testRunsSoFar };
		} else if (isNew) {
			st.stepUp = { tier: target, baseTier: base, kinds, sinceCall: f.callIndex, quietCalls: 0, effortOnly: false, testsAtStart: input.testRunsSoFar };
		} else if (st.stepUp) {
			st.stepUp.quietCalls = 0;
		}
		fired.push(...triggers.map((t) => `step_up_${t.kind}`));
		const detail = triggers.map((t) => t.detail).join("; ");
		if (st.stepUp!.effortOnly) {
			// Explained in step 9, once it is known whether the call stays on the current model.
			rule = "step_up_effort";
			effortTrouble = detail;
		} else if (tierRank(st.stepUp!.tier) > tierRank(tier)) {
			rule = `step_up_${triggers[0]!.kind}`;
			why += ` Trouble (${detail}): stepped up to ${st.stepUp!.tier}.`;
		}
	} else if (st.stepUp) {
		st.stepUp.quietCalls++;
		const testsSince = input.testRunsSoFar - st.stepUp.testsAtStart;
		const testOk = !p.step_down.require_passing_test || testsSince === 0 || f.lastTestPassed === true;
		if (st.stepUp.quietCalls >= p.step_down.quiet_calls && testOk) {
			fired.push("step_down_quiet");
			rule = "step_down_quiet";
			why += ` ${st.stepUp.quietCalls} quiet calls since the step-up${testsSince > 0 ? " and the latest test passed" : ""}: the step-up has ended.`;
			st.stepUp = null;
		}
	}
	if (st.stepUp && !st.stepUp.effortOnly && tierRank(st.stepUp.tier) > tierRank(tier)) {
		if (triggers.length === 0) {
			fired.push("active_step_up");
			rule = "active_step_up";
			const testsSince = input.testRunsSoFar - st.stepUp.testsAtStart;
			const waitingForTest = p.step_down.require_passing_test && testsSince > 0 && f.lastTestPassed !== true;
			why += ` Active step-up held ${st.stepUp.tier} (${st.stepUp.quietCalls}/${p.step_down.quiet_calls} quiet calls${waitingForTest ? "; waiting for a passing test" : ""}).`;
		}
		tier = st.stepUp.tier;
	}
	if (st.stepUp?.effortOnly && currentTier && tierRank(currentTier) > tierRank(tier)) {
		if (triggers.length === 0) {
			fired.push("active_step_up");
			rule = "active_step_up";
			const testsSince = input.testRunsSoFar - st.stepUp.testsAtStart;
			const waitingForTest = p.step_down.require_passing_test && testsSince > 0 && f.lastTestPassed !== true;
			why += ` Active effort step-up held ${currentTier} (${st.stepUp.quietCalls}/${p.step_down.quiet_calls} quiet calls${waitingForTest ? "; waiting for a passing test" : ""}).`;
		}
		tier = currentTier;
	}

	// 6. Sensitive-path floor. Sticky: once touched, it holds for the rest of the task.
	const sf = sensitiveFloor(p, f);
	if (sf.floor) {
		st.floor = st.floor ? maxTier(st.floor, sf.floor) : sf.floor;
		st.floorPaths = [...new Set([...st.floorPaths, ...sf.paths])].slice(0, 20);
	}
	if (st.floor) {
		st.floor = snapTier(p, st.floor);
		if (tierRank(tier) < tierRank(st.floor)) {
			fired.push("sensitive_floor");
			rule = "sensitive_floor";
			why += ` Sensitive path (${st.floorPaths.slice(0, 3).join(", ")}): never below ${st.floor}.`;
			tier = st.floor;
		}
	}

	// 7. Budget.
	if (input.spentUsd >= p.budget.max_cost_per_task_usd) {
		const cheapest = availableTiers(p)[0]!;
		const t = st.floor ? maxTier(cheapest, st.floor) : cheapest;
		if (t !== tier) {
			fired.push("budget_exceeded");
			rule = "budget_exceeded";
			why += ` Spent $${input.spentUsd.toFixed(2)} of $${p.budget.max_cost_per_task_usd.toFixed(2)}: cheapest allowed tier ${t}.`;
			tier = t;
		}
	}

	// 8. When not to switch.
	if (currentTier && tier !== currentTier) {
		const up = tierRank(tier) > tierRank(currentTier);
		// A move up from below the floor is forced (and passes the cap) even when the engine already proposed that tier.
		// A floor that only clamps a downgrade does not force it.
		const meetsFloor = up && st.floor !== null && st.floor !== undefined && tierRank(currentTier) < tierRank(st.floor);
		// An effort-only step-up does not ask for a switch, so it forces nothing.
		// A tier step-up forces its move up to its own tier, even when engine advice proposed that tier
		// or a higher one (the rule is then labelled engine_advice, but the step-up still asked for the switch).
		const stepUpTier = st.stepUp && !st.stepUp.effortOnly && tierRank(currentTier) < tierRank(st.stepUp.tier) ? st.stepUp.tier : null;
		if (up && stepUpTier && !meetsFloor && st.switches < p.no_switch.max_switches_per_task && tierRank(tier) > tierRank(stepUpTier) && prev.callsSinceSwitch < p.no_switch.min_calls_between_switches) {
			// Within the spacing window only the step-up's own move is forced: go as far as its tier, not the engine's.
			why += ` Only ${prev.callsSinceSwitch} calls since the last switch (minimum ${p.no_switch.min_calls_between_switches}): moved only as far as the step-up's ${stepUpTier}.`;
			tier = stepUpTier;
		}
		const stepUpMove = up && stepUpTier !== null && tierRank(tier) <= tierRank(stepUpTier);
		const forced = meetsFloor || stepUpMove || (up && rule.startsWith("step_up_") && rule !== "step_up_effort") || rule === "budget_exceeded";
		const target = model(input, tier);
		const econ = switchEconomics(currentModel, target, f.prefixTokens, f.avgOutputTokens, Math.max(200, f.newTokens), input.cache, input.now);
		let veto: string | null = null;
		if (!meetsFloor && st.switches >= p.no_switch.max_switches_per_task) {
			veto = "no_switch_cap";
			why += ` Switch cap reached (${st.switches} of ${p.no_switch.max_switches_per_task}); stayed.`;
		} else if (!forced && prev.callsSinceSwitch < p.no_switch.min_calls_between_switches) {
			veto = "no_switch_hysteresis";
			why += ` Only ${prev.callsSinceSwitch} calls since the last switch (minimum ${p.no_switch.min_calls_between_switches}); stayed.`;
		} else if (!forced && !up && econ.stay?.cacheWarm) {
			const pb = econ.paybackCalls;
			if (pb === null || pb > p.no_switch.require_payback_within_calls) {
				veto = "no_switch_payback";
				why += ` Switching would cost $${(econ.premiumUsd ?? 0).toFixed(4)} more on this call (warm cache of ${econ.stay.cachedTokens} tokens) and ${pb === null ? "never pays back" : `pays back after ${pb} calls`} (limit ${p.no_switch.require_payback_within_calls}); stayed.`;
			}
		}
		if (veto) {
			fired.push(veto);
			rule = veto;
			tier = currentTier;
		}
	}

	// 9. Effort.
	// Each tier runs at its policy effort. Engines' effort suggestions are recorded, not used:
	// effort moves only by the two rules below, so it cannot churn call to call.
	let effort: Effort = p.models[snapTier(p, tier)]!.effort;
	if (st.stepUp?.effortOnly) {
		if (tier === currentTier) {
			effort = clampEffort(effort, +1);
			if (effortTrouble !== null) why += ` Trouble (${effortTrouble}): raised effort on the current model instead of switching, to keep its cache.`;
		} else {
			// Another rule moved the call anyway: the step-up becomes a tier step-up on the model actually chosen.
			st.stepUp.effortOnly = false;
			if (tierRank(tier) > tierRank(st.stepUp.tier)) st.stepUp.tier = tier;
			if (rule === "step_up_effort") rule = "engine_advice";
			if (effortTrouble !== null) why += ` Trouble (${effortTrouble}): the call moves to ${tier} anyway, so effort is not raised separately.`;
		}
	}
	if (p.latency.when_exceeded === "lower_effort" && input.medianLatencySec !== null && input.medianLatencySec > p.latency.target_seconds_per_call && !st.stepUp) {
		fired.push("latency_lower_effort");
		why += ` Median call took ${input.medianLatencySec.toFixed(0)}s (target ${p.latency.target_seconds_per_call}s): one step less effort.`;
		effort = clampEffort(effort, -1);
		if (rule === "engine_advice") rule = "latency_lower_effort";
	}
	if (!rule) rule = "engine_advice";
	return finish(tier, effort, rule, why.trim());
}
