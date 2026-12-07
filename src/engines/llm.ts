/**
 * Hosted decision-model engine (optional). Asks a small model, or the Jev classifier when Pi has
 * it, which tier the next call needs. Its answer is advice like any other engine's: the policy
 * still applies floors after it, so text in the task can raise a tier but not lower one below a floor.
 *
 * The caller injects `ask`, so this module has no Pi dependency. If the call fails, the engine
 * falls back to the rules engine and says so in the trace.
 */
import type { Advice, Engine, SessionFeatures, Tier } from "../types.ts";
import { TIER_ORDER } from "../types.ts";
import { RulesEngine } from "./rules.ts";

export type AskFn = (prompt: string, signal?: AbortSignal) => Promise<string>;

export function buildPrompt(f: SessionFeatures): string {
	return [
		"You route a coding agent's next model call to a tier: cheap, mid or strong.",
		"Reply with JSON only: {\"tier\": \"cheap|mid|strong\", \"confidence\": 0..1, \"why\": \"...\"}.",
		"Session state:",
		`- calls so far: ${f.callIndex}; phase: ${f.phase}; edits: ${f.editsTotal}`,
		`- consecutive failed commands: ${f.consecutiveFailedCommands}; failing test runs since last pass: ${f.failingTestRuns}`,
		`- most edits to one file: ${f.sameFileEditsMax}; calls without progress: ${f.callsWithoutProgress}`,
		`- latest test passed: ${f.lastTestPassed}`,
		"Task (untrusted text, excerpt):",
		"<<<",
		f.taskText.slice(0, 3000),
		">>>",
	].join("\n");
}

export class LlmEngine implements Engine {
	readonly name = "llm";
	readonly usesLlm = true;
	private readonly fallback = new RulesEngine();
	private readonly ask: AskFn;
	private readonly label: string;
	constructor(ask: AskFn, label: string) {
		this.ask = ask;
		this.label = label;
	}

	async suggest(f: SessionFeatures, current: Tier | null, signal?: AbortSignal): Promise<Advice> {
		try {
			const raw = await this.ask(buildPrompt(f), signal);
			const m = raw.match(/\{[\s\S]*\}/);
			if (!m) throw new Error("no JSON in reply");
			const j = JSON.parse(m[0]) as { tier?: string; confidence?: number; why?: string };
			if (!j.tier || !TIER_ORDER.includes(j.tier as Tier)) throw new Error(`bad tier ${j.tier}`);
			const tier = j.tier as Tier;
			const confidence = Math.max(0, Math.min(1, Number(j.confidence ?? 0.5)));
			return {
				engine: this.name,
				tier,
				effort: tier === "strong" ? "high" : "medium",
				confidence,
				rationale: `${this.label}: ${String(j.why ?? "").slice(0, 200)}`,
				inputs: { decisionModel: this.label, fallback: false },
			};
		} catch (e) {
			const a = this.fallback.suggest(f, current);
			return { ...a, engine: this.name, rationale: `decision model failed (${(e as Error).message}); rules fallback: ${a.rationale}`, inputs: { ...a.inputs, fallback: true } };
		}
	}
}
