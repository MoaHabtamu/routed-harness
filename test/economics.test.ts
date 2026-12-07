import assert from "node:assert/strict";
import { test } from "node:test";
import { CacheTracker, estimateCall, priceCall, switchEconomics } from "../src/economics.ts";
import type { PoolModel } from "../src/types.ts";

// The brief's worked example: a 60,000-token prefix on a frontier model whose cache read costs
// 0.05 of input and cache write 1.25; the target model costs one fifth.
const frontier: PoolModel = {
	tier: "strong",
	ref: "p/frontier",
	provider: "p",
	id: "frontier",
	price: { input: 10, output: 0, cacheRead: 0.5, cacheWrite: 12.5 },
	cacheTtlSec: 300,
	effort: "high",
	midConvoEffort: false,
	writesBilled: true,
};
const fifth: PoolModel = { ...frontier, tier: "cheap", ref: "p/fifth", id: "fifth", price: { input: 2, output: 0, cacheRead: 0.1, cacheWrite: 2.5 } };

test("brief example: staying costs 3,000 token-equivalents, switching 15,000 (5x)", () => {
	const cache = new CacheTracker();
	cache.recordCall(frontier.ref, 60_000, 0);
	const e = switchEconomics(frontier, fifth, 60_000, 0, 500, cache, 10_000);
	// In frontier input-price units: usd / (10 / 1e6)
	const unit = 10 / 1e6;
	assert.equal(Math.round(e.stay!.usd / unit), 3_000);
	assert.equal(Math.round(e.switch!.usd / unit), 15_000);
	assert.equal(e.stay!.cacheWarm, true);
	assert.equal(e.switch!.cacheWarm, false);
	assert.ok(e.paybackCalls! > 1, "a warm switch only pays back over later calls");
});

test("cold cache (idle past the lifetime): switching to the cheaper model is cheaper right away", () => {
	const cache = new CacheTracker();
	cache.recordCall(frontier.ref, 60_000, 0);
	const e = switchEconomics(frontier, fifth, 60_000, 0, 500, cache, 301_000);
	assert.equal(e.stay!.cacheWarm, false);
	assert.ok(e.premiumUsd! < 0);
	assert.equal(e.paybackCalls, 0);
});

test("compaction resets every cache", () => {
	const cache = new CacheTracker();
	cache.recordCall(frontier.ref, 60_000, 0);
	cache.reset("compaction", 1000);
	const est = estimateCall(frontier, 20_000, 0, cache, 2000);
	assert.equal(est.cacheWarm, false);
	assert.equal(est.cachedTokens, 0);
});

test("cached tokens never exceed the current prefix", () => {
	const cache = new CacheTracker();
	cache.recordCall(frontier.ref, 60_000, 0);
	const est = estimateCall(frontier, 40_000, 0, cache, 1000);
	assert.equal(est.cachedTokens, 40_000);
});

test("providers without a cache-write price bill uncached input at the input price", () => {
	const noWrite: PoolModel = { ...fifth, price: { input: 2, output: 8, cacheRead: 0.2, cacheWrite: 0 } };
	assert.equal(priceCall(noWrite, 1_000_000, 0, 0), 2);
	assert.equal(priceCall(noWrite, 1_000_000, 1_000_000, 0), 0.2);
	assert.equal(priceCall(noWrite, 0, 0, 1_000_000), 8);
});

test("upgrade never pays back on cost", () => {
	const cache = new CacheTracker();
	cache.recordCall(fifth.ref, 60_000, 0);
	const e = switchEconomics(fifth, frontier, 60_000, 0, 500, cache, 1000);
	assert.equal(e.paybackCalls, null);
});

test("providers that report no cache writes are priced at input for uncached tokens", () => {
	const openaiLike: PoolModel = { ...fifth, provider: "openai", writesBilled: false };
	// 10,000 uncached tokens: billed-writes model pays cacheWrite 2.5, the other pays input 2.
	assert.equal(Math.round(priceCall(fifth, 10_000, 0, 0) * 1e6), 25_000);
	assert.equal(Math.round(priceCall(openaiLike, 10_000, 0, 0) * 1e6), 20_000);
	const cache = new CacheTracker();
	assert.equal(estimateCall(openaiLike, 10_000, 0, cache, 0).writesCache, false);
});
