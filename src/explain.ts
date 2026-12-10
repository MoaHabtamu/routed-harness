/** Plain-words explanations of decision records, for the /route command. */
import type { DecisionRecord } from "./trace.ts";

function usd(x: number | null | undefined): string {
	if (x === null || x === undefined) return "n/a";
	return `$${x.toFixed(4)}`;
}

function short(ref: string | null): string {
	return ref ? ref.split("/").slice(1).join("/") : "none";
}

export function explainDecision(r: DecisionRecord): string {
	const head = r.switched
		? `#${r.decision} switched ${short(r.from_model)} → ${short(r.model)} (${r.tier}, effort ${r.effort})`
		: `#${r.decision} ${r.from_model ? "stayed on" : "started on"} ${short(r.model)} (${r.tier}, effort ${r.effort})`;
	const lines = [head, `   why: ${r.explanation}`, `   rule: ${r.rule}`];
	const e = r.estimate;
	if (e.stay && e.switch) {
		const pb =
			r.level === "subtask" && e.payback_calls === null
				? ""
				: e.payback_calls === null
					? "; never pays back"
					: `; pays back after ${e.payback_calls} calls`;
		lines.push(
			`   next-call estimate: stay ${usd(e.stay.usd)} (${e.stay.cacheWarm ? `${e.stay.cachedTokens} tokens warm` : "cache cold"}) vs switch ${usd(e.switch.usd)} (${e.switch.cacheWarm ? `${e.switch.cachedTokens} tokens warm` : "cache cold"})${pb}`,
		);
	} else if (e.chosen) {
		lines.push(`   next-call estimate: ${usd(e.chosen.usd)} (${e.chosen.cacheWarm ? `${e.chosen.cachedTokens} of ${e.chosen.prefixTokens} tokens cached` : "cache cold"})`);
	}
	if (r.loses.notes.length) lines.push(`   gives up: ${r.loses.notes.join("; ")}`);
	if (r.actual) {
		lines.push(
			`   cost: ${usd(r.actual.costUsd)}${r.actual.costFromProvider ? ` at list price (provider charged ${usd(r.actual.providerCostUsd ?? 0)})` : ""} — ${r.actual.cacheRead} cached, ${r.actual.input} uncached, ${r.actual.cacheWrite} written, ${r.actual.output} output` +
				(r.actual.durationMs !== null ? `, ${(r.actual.durationMs / 1000).toFixed(1)}s` : ""),
		);
	}
	return lines.join("\n");
}

export function explainRecent(records: DecisionRecord[], n = 5): string {
	if (records.length === 0) return "No routing decisions yet in this session.";
	return records.slice(-n).map(explainDecision).join("\n\n");
}
