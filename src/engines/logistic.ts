/**
 * Logistic engine. No language model: a logistic regression over session features that
 * estimates the probability that the next call needs the strong model.
 *
 * Weights live in a JSON file (engines/logistic-weights.json) produced by
 * scripts/train-logistic.ts from tuning-run traces. The file says whether its weights were
 * trained or hand-set; the engine records that in every trace.
 */
import { readFileSync } from "node:fs";
import type { Advice, Engine, SessionFeatures, Tier } from "../types.ts";

export interface LogisticWeights {
	trained: boolean;
	/** Where the weights came from, e.g. "hand-set prior" or "trained on 40 tuning tasks". */
	source: string;
	bias: number;
	weights: Record<string, number>;
	/** p below this: cheap. */
	cheapBelow: number;
	/** p at or above this: strong. Between: mid. */
	strongFrom: number;
}

/** Features as the regression sees them: bounded, roughly unit scale. */
export function featureVector(f: SessionFeatures): Record<string, number> {
	return {
		first_call: f.callIndex === 0 ? 1 : 0,
		log_calls: Math.log1p(f.callIndex) / 4,
		log_prefix_k: Math.log1p(f.prefixTokens / 1000) / 5,
		explore: f.phase === "explore" ? 1 : 0,
		edit: f.phase === "edit" ? 1 : 0,
		verify_pass: f.phase === "verify" && f.lastTestPassed === true ? 1 : 0,
		consecutive_failed_cmds: Math.min(f.consecutiveFailedCommands, 5) / 5,
		recent_failed_cmds: Math.min(f.recentFailedCommands, 6) / 6,
		failing_test_runs: Math.min(f.failingTestRuns, 4) / 4,
		same_file_edits: Math.min(f.sameFileEditsMax, 6) / 6,
		no_progress: Math.min(f.callsWithoutProgress, 12) / 12,
		log_task_chars: Math.log1p(f.taskChars) / 10,
	};
}

export class LogisticEngine implements Engine {
	readonly name = "logistic";
	readonly usesLlm = false;
	private readonly w: LogisticWeights;
	constructor(w: LogisticWeights) {
		this.w = w;
	}

	static fromFile(path: string): LogisticEngine {
		return new LogisticEngine(JSON.parse(readFileSync(path, "utf8")) as LogisticWeights);
	}

	probability(f: SessionFeatures): { p: number; x: Record<string, number> } {
		const x = featureVector(f);
		let z = this.w.bias;
		for (const [k, v] of Object.entries(x)) z += (this.w.weights[k] ?? 0) * v;
		return { p: 1 / (1 + Math.exp(-z)), x };
	}

	suggest(f: SessionFeatures, _current: Tier | null): Advice {
		const { p, x } = this.probability(f);
		const tier: Tier = p < this.w.cheapBelow ? "cheap" : p >= this.w.strongFrom ? "strong" : "mid";
		// Confidence: distance from the nearest tier boundary, scaled to 0.5..1.
		const nearest = Math.min(Math.abs(p - this.w.cheapBelow), Math.abs(p - this.w.strongFrom));
		const confidence = Math.min(1, 0.5 + nearest * 2);
		return {
			engine: this.name,
			tier,
			effort: tier === "strong" ? "high" : "medium",
			confidence: Math.round(confidence * 100) / 100,
			rationale: `P(needs strong) = ${p.toFixed(2)} (${this.w.trained ? "trained" : "hand-set"} weights)`,
			inputs: { p: Math.round(p * 1000) / 1000, trained: this.w.trained, ...roundAll(x) },
		};
	}
}

function roundAll(x: Record<string, number>): Record<string, number> {
	const o: Record<string, number> = {};
	for (const [k, v] of Object.entries(x)) o[k] = Math.round(v * 1000) / 1000;
	return o;
}
