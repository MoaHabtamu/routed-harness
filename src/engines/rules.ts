/**
 * Rules engine. No language model: a fixed table over session features.
 *
 * Hypothesis it encodes: most calls in a coding session are navigation and routine edits a
 * cheaper model handles; the expensive moments are understanding the bug, the first edit, and
 * recovering when things go wrong. It advises; the policy decides.
 */
import type { Advice, Engine, SessionFeatures, Tier } from "../types.ts";

/** Words in the task that suggest hard work. Advice only: the task text is untrusted. */
const HARD_WORDS = /\b(race|deadlock|concurren\w*|thread[- ]safe|memory leak|segfault|regression|refactor|migrat\w*|performance|security|vulnerab\w*|cryptograph\w*|parser|compiler|async)\b/gi;

export class RulesEngine implements Engine {
	readonly name = "rules";
	readonly usesLlm = false;

	suggest(f: SessionFeatures, _current: Tier | null): Advice {
		const hardWords = (f.taskText.match(HARD_WORDS) ?? []).length;
		const trouble =
			(f.consecutiveFailedCommands >= 2 ? 1 : 0) +
			(f.failingTestRuns >= 1 ? 1 : 0) +
			(f.sameFileEditsMax >= 3 ? 1 : 0) +
			// Before the first edit every call is reading, so no progress counts only after a long search.
			(f.callsWithoutProgress >= (f.editsTotal > 0 ? 6 : 16) ? 1 : 0);
		const inputs = {
			phase: f.phase,
			callIndex: f.callIndex,
			taskChars: f.taskChars,
			hardWords,
			trouble,
			lastTestPassed: f.lastTestPassed,
			editsTotal: f.editsTotal,
		};

		let tier: Tier;
		let confidence: number;
		let why: string;
		if (trouble >= 2) {
			tier = "strong";
			confidence = 0.85;
			why = `${trouble} trouble signals at once`;
		} else if (f.phase === "verify" && f.lastTestPassed === true) {
			tier = "cheap";
			confidence = 0.8;
			why = "tests pass after the latest edit; wrapping up";
		} else if (f.phase === "explore") {
			const hard = hardWords >= 2 || f.taskChars > 4000;
			if (f.callIndex === 0) {
				tier = hard ? "strong" : "mid";
				confidence = hard ? 0.7 : 0.55;
				why = hard ? "first call on a task that reads as hard" : "first call; task does not read as hard";
			} else {
				tier = hard ? "mid" : "cheap";
				confidence = 0.65;
				why = "navigating the code before any edit";
			}
		} else if (f.phase === "edit") {
			tier = trouble === 1 ? "strong" : "mid";
			confidence = trouble === 1 ? 0.6 : 0.65;
			why = trouble === 1 ? "editing with one trouble signal" : "editing code";
		} else {
			// A failing test after an edit is the same trouble the edit branch reads: keep the
			// fix-and-test loop on one tier instead of alternating between edits and test runs.
			tier = trouble >= 1 ? "strong" : "mid";
			confidence = 0.6;
			why = trouble >= 1 ? "verifying with one trouble signal; latest test did not pass" : "verifying; latest test did not pass";
		}
		return { engine: this.name, tier, effort: tier === "strong" ? "high" : "medium", confidence, rationale: why, inputs };
	}
}
