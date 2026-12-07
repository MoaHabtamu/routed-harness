/**
 * The switch-cost model.
 *
 * Before any change of model, estimate the next call's cost if we stay and if we switch:
 *
 *   cost = cached × cacheRead + uncached × (cacheWrite if the provider bills cache writes, else input)
 *        + expectedOutput × output                                  (all prices per 1M tokens)
 *
 * `cached` is the part of the prefix this model's provider cache still holds: the prefix sent on
 * this model's latest call, if that call was within the cache lifetime and no compaction has
 * happened since; otherwise zero. A model the session never used has a cold cache.
 *
 * A switch pays back when the one-off premium on the switching call is recovered by the per-call
 * saving once both models are warm:  paybackCalls = ceil(premium / steadySaving).
 */
import type { CallEstimate, PoolModel, SwitchEconomics } from "./types.ts";

interface CacheEntry {
	lastUsedAt: number;
	cachedPrefixTokens: number;
	epoch: number;
}

/** Tracks, per model, what its provider cache should still hold. */
export class CacheTracker {
	private entries = new Map<string, CacheEntry>();
	private epoch = 0;
	/** Why the latest reset happened, for the trace. */
	lastReset: { at: number; reason: string } | null = null;

	/** Record a completed call: the model's cache now holds `prefixTokens`, refreshed at `at`. */
	recordCall(modelRef: string, prefixTokens: number, at: number): void {
		this.entries.set(modelRef, { lastUsedAt: at, cachedPrefixTokens: prefixTokens, epoch: this.epoch });
	}

	/** A compaction or any rewrite of the prefix: every cache is cold from here. */
	reset(reason: string, at: number): void {
		this.epoch++;
		this.lastReset = { at, reason };
	}

	get currentEpoch(): number {
		return this.epoch;
	}

	/** Tokens of `prefixTokens` the model's cache should still hold at time `now`. */
	cachedTokens(model: PoolModel, prefixTokens: number, now: number): { cached: number; warm: boolean; ageSec: number | null } {
		const e = this.entries.get(model.ref);
		if (!e || e.epoch !== this.epoch) return { cached: 0, warm: false, ageSec: null };
		const ageSec = (now - e.lastUsedAt) / 1000;
		if (ageSec >= model.cacheTtlSec) return { cached: 0, warm: false, ageSec };
		return { cached: Math.min(e.cachedPrefixTokens, prefixTokens), warm: true, ageSec };
	}

	snapshot(): Record<string, { ageSec: number; cachedPrefixTokens: number; sameEpoch: boolean }> {
		const now = Date.now();
		const out: Record<string, { ageSec: number; cachedPrefixTokens: number; sameEpoch: boolean }> = {};
		for (const [k, e] of this.entries) {
			out[k] = { ageSec: Math.round((now - e.lastUsedAt) / 100) / 10, cachedPrefixTokens: e.cachedPrefixTokens, sameEpoch: e.epoch === this.epoch };
		}
		return out;
	}
}

export function priceCall(model: PoolModel, prefixTokens: number, cachedTokens: number, outputTokens: number): number {
	const uncached = Math.max(0, prefixTokens - cachedTokens);
	const writes = model.writesBilled && model.price.cacheWrite > 0;
	const usd =
		(cachedTokens * model.price.cacheRead + uncached * (writes ? model.price.cacheWrite : model.price.input) + outputTokens * model.price.output) / 1e6;
	return usd;
}

export function estimateCall(model: PoolModel, prefixTokens: number, outputTokens: number, cache: CacheTracker, now: number): CallEstimate {
	const c = cache.cachedTokens(model, prefixTokens, now);
	return {
		model: model.ref,
		prefixTokens,
		cachedTokens: c.cached,
		uncachedTokens: Math.max(0, prefixTokens - c.cached),
		writesCache: model.writesBilled && model.price.cacheWrite > 0,
		expectedOutputTokens: outputTokens,
		usd: round6(priceCall(model, prefixTokens, c.cached, outputTokens)),
		cacheWarm: c.warm,
		cacheAgeSec: c.ageSec === null ? null : Math.round(c.ageSec * 10) / 10,
	};
}

/**
 * Stay-versus-switch economics for the next call.
 * `newTokensPerCall` is how much the prefix grows per call (new tool output plus the response),
 * used for the steady-state comparison.
 */
export function switchEconomics(
	current: PoolModel | null,
	target: PoolModel,
	prefixTokens: number,
	outputTokens: number,
	newTokensPerCall: number,
	cache: CacheTracker,
	now: number,
): SwitchEconomics {
	const sw = estimateCall(target, prefixTokens, outputTokens, cache, now);
	if (!current || current.ref === target.ref) {
		return { stay: current ? sw : null, switch: current ? null : sw, premiumUsd: null, steadySavingUsd: null, paybackCalls: null };
	}
	const stay = estimateCall(current, prefixTokens, outputTokens, cache, now);
	const premium = sw.usd - stay.usd;
	// Steady state: both caches warm, the prefix grows by newTokensPerCall each call.
	const nextPrefix = prefixTokens + newTokensPerCall;
	const steadyStay = priceCall(current, nextPrefix, prefixTokens, outputTokens);
	const steadySwitch = priceCall(target, nextPrefix, prefixTokens, outputTokens);
	const saving = steadyStay - steadySwitch;
	let payback: number | null;
	if (premium <= 0) payback = 0;
	else if (saving > 0) payback = Math.ceil(premium / saving);
	else payback = null;
	return { stay, switch: sw, premiumUsd: round6(premium), steadySavingUsd: round6(saving), paybackCalls: payback };
}

export function round6(x: number): number {
	return Math.round(x * 1e6) / 1e6;
}
