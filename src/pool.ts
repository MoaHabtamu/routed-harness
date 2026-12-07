/**
 * Resolves the policy's tiers to concrete models from Pi's catalog: prices, cache lifetime,
 * and whether the model accepts an effort change mid-conversation.
 */
import type { Policy } from "./policy/schema.ts";
import type { PoolModel, Price, Tier } from "./types.ts";
import { TIER_ORDER } from "./types.ts";

/** Default cache lifetime when neither the catalog nor the policy gives one (seconds). */
export const DEFAULT_CACHE_TTL_SEC = 300;

export interface CatalogModel {
	provider: string;
	id: string;
	cost?: Partial<Price>;
	promptCache?: { short?: number; long?: number };
	compat?: { supportsMidConvoEffort?: boolean };
}

/**
 * Providers whose APIs report no cache-write tokens. Pi then records every uncached prompt token
 * as plain input (openai-responses-shared.js subtracts only reported writes), so the input price
 * applies even though the catalog lists a cacheWrite price.
 */
export const PROVIDERS_WITHOUT_BILLED_WRITES = new Set(["openai", "openai-codex", "azure-openai-responses"]);

export type Pool = Record<Tier, PoolModel | undefined>;

export function splitRef(ref: string): { provider: string; id: string } {
	const i = ref.indexOf("/");
	return { provider: ref.slice(0, i), id: ref.slice(i + 1) };
}

export function resolvePool(policy: Policy, find: (provider: string, id: string) => CatalogModel | undefined): Pool {
	const pool = {} as Pool;
	for (const t of TIER_ORDER) {
		const tm = policy.models[t];
		if (!tm) continue;
		const { provider, id } = splitRef(tm.model);
		const cat = find(provider, id);
		const price = tm.price ?? (cat?.cost as Price | undefined);
		if (!price || price.input === undefined) {
			throw new Error(`router: ${tm.model} (${t}) is not in Pi's catalog and the policy gives no price`);
		}
		pool[t] = {
			tier: t,
			ref: tm.model,
			provider,
			id,
			price: { input: price.input, output: price.output ?? 0, cacheRead: price.cacheRead ?? 0, cacheWrite: price.cacheWrite ?? 0 },
			cacheTtlSec: tm.cache_ttl_seconds ?? cat?.promptCache?.short ?? DEFAULT_CACHE_TTL_SEC,
			effort: tm.effort,
			midConvoEffort: cat?.compat?.supportsMidConvoEffort === true,
			writesBilled: tm.cache_writes_billed ?? !PROVIDERS_WITHOUT_BILLED_WRITES.has(provider),
		};
	}
	return pool;
}

export function tierOfModel(pool: Pool, ref: string): Tier | null {
	for (const t of TIER_ORDER) if (pool[t]?.ref === ref) return t;
	return null;
}
