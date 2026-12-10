/**
 * Loads and validates the policy file. Validation is strict: an unknown key or a missing
 * rule is an error, so POLICY.md and the code cannot silently drift apart.
 */
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { type Effort, EFFORT_ORDER, type Tier, TIER_ORDER } from "../types.ts";

export interface TierModel {
	model: string;
	effort: Effort;
	price?: { input: number; output: number; cacheRead: number; cacheWrite: number };
	cache_ttl_seconds?: number;
}

export interface SensitivePath {
	pattern: string;
	min_tier: Tier;
}

export interface Policy {
	version: string;
	models: Partial<Record<Tier, TierModel>>;
	pinned: Tier;
	start_tier: Tier;
	/** Engine advice for a tier the pool lacks rounds up (default) or down. Floors and step-ups always round up. */
	missing_tier_advice: "up" | "down";
	budget: { max_cost_per_task_usd: number; when_exceeded: "cheapest_allowed" };
	latency: { target_seconds_per_call: number; when_exceeded: "lower_effort" | "ignore" };
	sensitive_paths: SensitivePath[];
	step_up: {
		failed_commands_in_a_row: number;
		failing_test_runs: number;
		same_file_edits: number;
		calls_without_progress: number;
		/** The same trigger before the session's first edit, when every call is reading (default: calls_without_progress). */
		calls_without_progress_before_edit: number;
		raise_effort_first: boolean;
	};
	step_down: { quiet_calls: number; require_passing_test: boolean };
	no_switch: {
		min_calls_between_switches: number;
		max_switches_per_task: number;
		require_payback_within_calls: number;
		min_confidence_to_step_down: number;
	};
	subtasks: { enabled: boolean; max_tier: Tier; timeout_seconds: number };
	compaction: { summary_tier: Tier };
}

const TOP_KEYS = [
	"version",
	"models",
	"pinned",
	"start_tier",
	"missing_tier_advice",
	"budget",
	"latency",
	"sensitive_paths",
	"step_up",
	"step_down",
	"no_switch",
	"subtasks",
	"compaction",
] as const;

class PolicyError extends Error {}

function fail(msg: string): never {
	throw new PolicyError(`policy: ${msg}`);
}

function obj(v: unknown, where: string): Record<string, unknown> {
	if (v === null || typeof v !== "object" || Array.isArray(v)) fail(`${where} must be a mapping`);
	return v as Record<string, unknown>;
}

/** Keys a policy may leave out; each has a default that keeps older policies' behaviour. */
const OPTIONAL_KEYS = new Set(["missing_tier_advice", "calls_without_progress_before_edit"]);

function onlyKeys(o: Record<string, unknown>, keys: readonly string[], where: string): void {
	for (const k of Object.keys(o)) if (!keys.includes(k)) fail(`unknown key ${where}.${k}`);
	for (const k of keys) if (!(k in o) && !OPTIONAL_KEYS.has(k)) fail(`missing key ${where}.${k}`);
}

function num(v: unknown, where: string, min = 0): number {
	if (typeof v !== "number" || !Number.isFinite(v) || v < min) fail(`${where} must be a number >= ${min}`);
	return v;
}
function bool(v: unknown, where: string): boolean {
	if (typeof v !== "boolean") fail(`${where} must be true or false`);
	return v;
}
function tier(v: unknown, where: string): Tier {
	if (typeof v !== "string" || !TIER_ORDER.includes(v as Tier)) fail(`${where} must be one of ${TIER_ORDER.join(", ")}`);
	return v as Tier;
}
function effort(v: unknown, where: string): Effort {
	if (typeof v !== "string" || !EFFORT_ORDER.includes(v as Effort)) fail(`${where} must be one of ${EFFORT_ORDER.join(", ")}`);
	return v as Effort;
}
function str(v: unknown, where: string): string {
	if (typeof v !== "string" || !v) fail(`${where} must be text`);
	return v;
}

export function parsePolicy(text: string): Policy {
	const raw = obj(parse(text), "policy");
	onlyKeys(raw, TOP_KEYS, "policy");

	const modelsRaw = obj(raw.models, "models");
	const models: Policy["models"] = {};
	for (const [k, v] of Object.entries(modelsRaw)) {
		const t = tier(k, `models.${k}`);
		const m = obj(v, `models.${k}`);
		for (const key of Object.keys(m)) {
			if (!["model", "effort", "price", "cache_ttl_seconds"].includes(key)) fail(`unknown key models.${k}.${key}`);
		}
		const ref = str(m.model, `models.${k}.model`);
		if (!ref.includes("/")) fail(`models.${k}.model must be provider/model`);
		const tm: TierModel = { model: ref, effort: effort(m.effort, `models.${k}.effort`) };
		if (m.price !== undefined) {
			const p = obj(m.price, `models.${k}.price`);
			onlyKeys(p, ["input", "output", "cacheRead", "cacheWrite"], `models.${k}.price`);
			tm.price = {
				input: num(p.input, "price.input"),
				output: num(p.output, "price.output"),
				cacheRead: num(p.cacheRead, "price.cacheRead"),
				cacheWrite: num(p.cacheWrite, "price.cacheWrite"),
			};
		}
		if (m.cache_ttl_seconds !== undefined) tm.cache_ttl_seconds = num(m.cache_ttl_seconds, "cache_ttl_seconds", 1);
		models[t] = tm;
	}
	if (!models.strong || !models.cheap) fail("models must define at least strong and cheap");

	const definedTier = (v: unknown, where: string): Tier => {
		const t = tier(v, where);
		if (!models[t]) fail(`${where} names tier ${t}, which has no model`);
		return t;
	};

	const budget = obj(raw.budget, "budget");
	onlyKeys(budget, ["max_cost_per_task_usd", "when_exceeded"], "budget");
	if (budget.when_exceeded !== "cheapest_allowed") fail("budget.when_exceeded must be cheapest_allowed");

	const latency = obj(raw.latency, "latency");
	onlyKeys(latency, ["target_seconds_per_call", "when_exceeded"], "latency");
	if (latency.when_exceeded !== "lower_effort" && latency.when_exceeded !== "ignore") {
		fail("latency.when_exceeded must be lower_effort or ignore");
	}

	if (!Array.isArray(raw.sensitive_paths)) fail("sensitive_paths must be a list");
	const sensitive = raw.sensitive_paths.map((e, i) => {
		const o = obj(e, `sensitive_paths[${i}]`);
		onlyKeys(o, ["pattern", "min_tier"], `sensitive_paths[${i}]`);
		return { pattern: str(o.pattern, `sensitive_paths[${i}].pattern`), min_tier: definedTier(o.min_tier, `sensitive_paths[${i}].min_tier`) };
	});

	const up = obj(raw.step_up, "step_up");
	onlyKeys(up, ["failed_commands_in_a_row", "failing_test_runs", "same_file_edits", "calls_without_progress", "calls_without_progress_before_edit", "raise_effort_first"], "step_up");
	const down = obj(raw.step_down, "step_down");
	onlyKeys(down, ["quiet_calls", "require_passing_test"], "step_down");
	const ns = obj(raw.no_switch, "no_switch");
	onlyKeys(ns, ["min_calls_between_switches", "max_switches_per_task", "require_payback_within_calls", "min_confidence_to_step_down"], "no_switch");
	const sub = obj(raw.subtasks, "subtasks");
	onlyKeys(sub, ["enabled", "max_tier", "timeout_seconds"], "subtasks");
	const comp = obj(raw.compaction, "compaction");
	onlyKeys(comp, ["summary_tier"], "compaction");

	const missing = raw.missing_tier_advice ?? "up";
	if (missing !== "up" && missing !== "down") fail("missing_tier_advice must be up or down");
	const cwp = num(up.calls_without_progress, "step_up.calls_without_progress", 1);

	const conf = num(ns.min_confidence_to_step_down, "no_switch.min_confidence_to_step_down");
	if (conf > 1) fail("no_switch.min_confidence_to_step_down must be at most 1");

	return {
		version: str(raw.version, "version"),
		models,
		pinned: definedTier(raw.pinned, "pinned"),
		start_tier: definedTier(raw.start_tier, "start_tier"),
		missing_tier_advice: missing,
		budget: { max_cost_per_task_usd: num(budget.max_cost_per_task_usd, "budget.max_cost_per_task_usd"), when_exceeded: "cheapest_allowed" },
		latency: {
			target_seconds_per_call: num(latency.target_seconds_per_call, "latency.target_seconds_per_call", 1),
			when_exceeded: latency.when_exceeded as "lower_effort" | "ignore",
		},
		sensitive_paths: sensitive,
		step_up: {
			failed_commands_in_a_row: num(up.failed_commands_in_a_row, "step_up.failed_commands_in_a_row", 1),
			failing_test_runs: num(up.failing_test_runs, "step_up.failing_test_runs", 1),
			same_file_edits: num(up.same_file_edits, "step_up.same_file_edits", 1),
			calls_without_progress: cwp,
			calls_without_progress_before_edit:
				up.calls_without_progress_before_edit === undefined
					? cwp
					: num(up.calls_without_progress_before_edit, "step_up.calls_without_progress_before_edit", 1),
			raise_effort_first: bool(up.raise_effort_first, "step_up.raise_effort_first"),
		},
		step_down: {
			quiet_calls: num(down.quiet_calls, "step_down.quiet_calls", 1),
			require_passing_test: bool(down.require_passing_test, "step_down.require_passing_test"),
		},
		no_switch: {
			min_calls_between_switches: num(ns.min_calls_between_switches, "no_switch.min_calls_between_switches"),
			max_switches_per_task: num(ns.max_switches_per_task, "no_switch.max_switches_per_task"),
			require_payback_within_calls: num(ns.require_payback_within_calls, "no_switch.require_payback_within_calls"),
			min_confidence_to_step_down: conf,
		},
		subtasks: {
			enabled: bool(sub.enabled, "subtasks.enabled"),
			max_tier: definedTier(sub.max_tier, "subtasks.max_tier"),
			timeout_seconds: num(sub.timeout_seconds, "subtasks.timeout_seconds", 1),
		},
		compaction: { summary_tier: definedTier(comp.summary_tier, "compaction.summary_tier") },
	};
}

export function loadPolicy(path: string): Policy {
	return parsePolicy(readFileSync(path, "utf8"));
}

/** Tiers that have a model, cheapest first. */
export function availableTiers(p: Policy): Tier[] {
	return TIER_ORDER.filter((t) => p.models[t]);
}

/** Next tier up that has a model, or the same tier at the top. */
export function tierUp(p: Policy, t: Tier, steps = 1): Tier {
	const tiers = availableTiers(p);
	let i = tiers.indexOf(t);
	if (i < 0) i = 0;
	return tiers[Math.min(tiers.length - 1, i + steps)]!;
}

/** Snap a tier to one that has a model, rounding down; up when nothing is below. */
export function snapTierDown(p: Policy, t: Tier): Tier {
	const tiers = availableTiers(p);
	const below = tiers.filter((x) => TIER_ORDER.indexOf(x) <= TIER_ORDER.indexOf(t));
	return below.length ? below[below.length - 1]! : snapTier(p, t);
}

/** Snap a tier to one that has a model, rounding up. */
export function snapTier(p: Policy, t: Tier): Tier {
	const tiers = availableTiers(p);
	return tiers.find((x) => TIER_ORDER.indexOf(x) >= TIER_ORDER.indexOf(t)) ?? tiers[tiers.length - 1]!;
}
