/**
 * Train the logistic engine's weights from tuning runs.
 *
 *   node --experimental-strip-types scripts/train-logistic.ts <tuning-traces-dir> <labels.json> [out.json]
 *
 * Labels: { "<task id>": { "A": true|false, "B": true|false } } — whether the strong-pinned and the
 * cheap-pinned configuration passed that tuning task (scripts/labels.py builds it from runs/tuning).
 * Each decision point of a routed tuning run becomes one example with the task's label:
 *   y = 1  if the cheap model failed the task and the strong model passed it (the task needs strong)
 *   y = 0  if the cheap model passed it
 *   (tasks both failed carry no signal about which model to use and are skipped)
 * This is a task-level label spread over a task's decision points: it teaches "sessions that look
 * like this belong to tasks that need the strong model", not which single call needed it.
 * Plain gradient descent with L2; no dependencies. Never train on held-out tasks.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { featureVector, type LogisticWeights } from "../src/engines/logistic.ts";
import type { DecisionRecord } from "../src/trace.ts";
import type { SessionFeatures } from "../src/types.ts";

const [dir, labelsPath, out = "src/engines/logistic-weights.json"] = process.argv.slice(2);
if (!dir || !labelsPath) {
	console.error("usage: train-logistic.ts <tuning-traces-dir> <labels.json> [out.json]");
	process.exit(2);
}
const labels = JSON.parse(readFileSync(labelsPath, "utf8")) as Record<string, { A: boolean; B: boolean }>;
const heldout = (() => {
	try {
		return readFileSync("HELDOUT.md", "utf8");
	} catch {
		return "";
	}
})();

const X: Record<string, number>[] = [];
const Y: number[] = [];
const tasks = new Set<string>();
for (const f of readdirSync(dir).filter((x) => x.endsWith(".jsonl"))) {
	for (const line of readFileSync(join(dir, f), "utf8").split("\n")) {
		if (!line.trim()) continue;
		const r = JSON.parse(line) as DecisionRecord;
		if (r.kind !== "decision" || !r.engine_input) continue;
		const task = (r.task ?? "").replace(/__[A-Za-z0-9]{6,8}$/, "");
		if (heldout.includes(task)) throw new Error(`refusing to train on held-out task ${task}`);
		const lab = labels[task];
		if (!lab) continue;
		let y: number;
		if (!lab.B && lab.A) y = 1;
		else if (lab.B) y = 0;
		else continue;
		X.push(featureVector({ taskText: "", filesTouched: [], thinkingBlocksByModel: {}, ...r.engine_input } as SessionFeatures));
		Y.push(y);
		tasks.add(task);
	}
}
if (X.length < 20) {
	console.error(`only ${X.length} labelled decision points; need at least 20`);
	process.exit(1);
}
const keys = Object.keys(X[0]!);
const w: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 0]));
let b = 0;
const lr = 0.5;
const l2 = 0.01;
const sig = (z: number) => 1 / (1 + Math.exp(-z));
for (let epoch = 0; epoch < 3000; epoch++) {
	const g: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 0]));
	let gb = 0;
	for (let i = 0; i < X.length; i++) {
		const x = X[i]!;
		const p = sig(b + keys.reduce((s, k) => s + w[k]! * x[k]!, 0));
		const e = p - Y[i]!;
		for (const k of keys) g[k]! += e * x[k]!;
		gb += e;
	}
	for (const k of keys) w[k] = w[k]! - lr * (g[k]! / X.length + l2 * w[k]!);
	b -= lr * (gb / X.length);
}
let correct = 0;
for (let i = 0; i < X.length; i++) {
	const p = sig(b + keys.reduce((s, k) => s + w[k]! * X[i]![k]!, 0));
	if ((p >= 0.5 ? 1 : 0) === Y[i]) correct++;
}
const pos = Y.filter((y) => y === 1).length;
const weights: LogisticWeights = {
	trained: true,
	source: `trained on ${X.length} decision points from ${tasks.size} tuning tasks (${pos} labelled needs-strong); training accuracy ${(correct / X.length).toFixed(2)}`,
	bias: Math.round(b * 1000) / 1000,
	weights: Object.fromEntries(keys.map((k) => [k, Math.round(w[k]! * 1000) / 1000])),
	cheapBelow: 0.35,
	strongFrom: 0.65,
};
writeFileSync(out, `${JSON.stringify(weights, null, 2)}\n`);
console.log(weights.source);
console.log(`wrote ${out}`);
