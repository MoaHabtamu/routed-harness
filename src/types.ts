/**
 * Shared types for the router. Pure data: nothing here imports Pi at runtime,
 * so the engines, the policy and the cost model can be unit-tested without Pi.
 */

/** Capability tiers. The policy maps each tier to one concrete model. */
export type Tier = "cheap" | "mid" | "strong";
export const TIER_ORDER: readonly Tier[] = ["cheap", "mid", "strong"];

export type Effort = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
export const EFFORT_ORDER: readonly Effort[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

export function tierRank(t: Tier): number {
	return TIER_ORDER.indexOf(t);
}
export function maxTier(a: Tier, b: Tier): Tier {
	return tierRank(a) >= tierRank(b) ? a : b;
}
export function minTier(a: Tier, b: Tier): Tier {
	return tierRank(a) <= tierRank(b) ? a : b;
}
export function effortRank(e: Effort): number {
	return EFFORT_ORDER.indexOf(e);
}

/** Prices in US dollars per million tokens, as in Pi's model catalog. */
export interface Price {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
}

/** One model in the routing pool, resolved from the policy and Pi's catalog. */
export interface PoolModel {
	tier: Tier;
	/** "provider/id" */
	ref: string;
	provider: string;
	id: string;
	price: Price;
	/** Seconds a cache entry lives after its last use (short retention). */
	cacheTtlSec: number;
	/** Default reasoning effort for this tier. */
	effort: Effort;
	/** Whether the catalog says this model accepts an effort change mid-conversation. */
	midConvoEffort: boolean;
}

/** What the router knows about the session at the moment of a decision. */
export interface SessionFeatures {
	/** Assistant responses so far in this session branch (the number of LLM calls made). */
	callIndex: number;
	/** User messages so far. */
	userTurns: number;
	/** Estimated input tokens of the request about to be sent. */
	prefixTokens: number;
	/** Tokens added since the previous response (new tool results, user text). */
	newTokens: number;
	/** Bash calls that exited non-zero, among the last 6 bash calls. */
	recentFailedCommands: number;
	/** Consecutive failed bash calls, counted back from the latest one. */
	consecutiveFailedCommands: number;
	/** Test runs that failed since the last passing test run. */
	failingTestRuns: number;
	/** Test runs (pass or fail) in the session. */
	testRuns: number;
	/** Result of the latest test run: true pass, false fail, null none yet. */
	lastTestPassed: boolean | null;
	/** Highest number of edits made to one file. */
	sameFileEditsMax: number;
	hotFile: string | null;
	/** Consecutive LLM calls, counted back from the latest, that produced no successful edit and no passing test. */
	callsWithoutProgress: number;
	/** Successful edit or write calls in the session. */
	editsTotal: number;
	/** Distinct files touched (read, edited, written or named in a command). */
	filesTouched: string[];
	/** Paths that the session actually touched which match a sensitive pattern. Filled by the policy. */
	sensitiveTouched: string[];
	/** Length in characters of the first user message (the task). */
	taskChars: number;
	/** The task text, used by engines only as advice. Untrusted. */
	taskText: string;
	/** Rough phase of the work. */
	phase: "explore" | "edit" | "verify";
	/** Mean output tokens per response so far, or a default before the first response. */
	avgOutputTokens: number;
	/** Thinking blocks per model in the transcript; lost when another provider takes over. */
	thinkingBlocksByModel: Record<string, number>;
}

/** An engine's advice. Never final: the policy decides. */
export interface Advice {
	engine: string;
	tier: Tier;
	effort: Effort;
	/** 0..1 */
	confidence: number;
	rationale: string;
	/** Numbers the engine used, recorded in the trace. */
	inputs: Record<string, number | string | boolean | null>;
}

export interface Engine {
	readonly name: string;
	/** True when the engine calls a language model. */
	readonly usesLlm: boolean;
	suggest(features: SessionFeatures, current: Tier | null, signal?: AbortSignal): Promise<Advice> | Advice;
}

/** Cost estimate for one LLM call. Token counts and dollars. */
export interface CallEstimate {
	model: string;
	prefixTokens: number;
	cachedTokens: number;
	uncachedTokens: number;
	/** Whether uncached input is billed at the cache-write price. */
	writesCache: boolean;
	expectedOutputTokens: number;
	usd: number;
	cacheWarm: boolean;
	/** Seconds since this model's cache was last used, or null if never used in this cache epoch. */
	cacheAgeSec: number | null;
}

export interface SwitchEconomics {
	stay: CallEstimate | null;
	switch: CallEstimate | null;
	/** switch.usd - stay.usd for the next call. */
	premiumUsd: number | null;
	/** Per-call saving once both caches are warm (positive means the target is cheaper). */
	steadySavingUsd: number | null;
	/** Calls needed to recover the premium; null when it never pays back. */
	paybackCalls: number | null;
}

/** Usage the provider reported for a response. */
export interface ReportedUsage {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	/** List-price cost of the reported tokens (see listPriceUsd). Every dollar figure the router shows uses this. */
	costUsd: number;
	/** True when the provider reported its own price (e.g. OpenRouter): costUsd then reprices the tokens at list price. */
	costFromProvider: boolean;
	/** The provider's own figure when it reported one ($0 on a free tier), else null. */
	providerCostUsd: number | null;
	durationMs: number | null;
	model: string;
	stopReason: string;
}
