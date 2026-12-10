/**
 * Second routing level: a sub-task handed to a fresh Pi process with a written spec instead of
 * the parent's history. The child starts with an empty cache, so choosing its model costs no
 * cache rebuild beyond the spec itself — the cheap place to switch.
 *
 * The child-process handling follows Pi's subagent example extension
 * (examples/extensions/subagent/index.ts, MIT): spawn `pi --mode json -p --no-session` and read
 * `message_end` events from stdout.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { basename } from "node:path";

export interface SubtaskSpec {
	title: string;
	goal: string;
	/** What the parent already learned, so the child does not rediscover it. */
	known: string;
	files: string[];
	constraints: string;
	acceptance: string;
}

/** The child's whole context besides Pi's own system prompt. Written by the router, not by Pi. */
export function renderSpec(s: SubtaskSpec): string {
	return [
		`# Sub-task: ${s.title}`,
		"",
		"You are working on one part of a larger change. The parent agent wrote this spec; you do not see its conversation.",
		"",
		"## Goal",
		s.goal,
		"",
		"## What is already known",
		s.known || "(nothing beyond the goal)",
		"",
		"## Relevant files",
		s.files.length ? s.files.map((f) => `- ${f}`).join("\n") : "(none named)",
		"",
		"## Constraints",
		s.constraints || "Change only what the goal needs. Do not touch unrelated files.",
		"",
		"## Done when",
		s.acceptance || "The goal is met and any test you ran passes.",
		"",
		"## Report back",
		"End with a short report: what you changed (files and why), what you ran to check it and the result, and anything left undone.",
	].join("\n");
}

export interface ChildUsageRow {
	model: string;
	provider: string;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	costUsd: number;
	/** Per-component catalog cost split when reported by Pi, so parent usage entries stay balanced. */
	costSplit?: { input: number; output: number; cacheRead: number; cacheWrite: number };
	/** The provider reported this price itself (e.g. OpenRouter); the parent reprices it at list price. */
	fromProvider: boolean;
	timestamp: number;
	durationMs: number | null;
}

export interface ChildResult {
	exit: "completed" | "failed" | "aborted" | "timeout";
	finalText: string;
	rows: ChildUsageRow[];
	stderr: string;
	turns: number;
}

function piInvocation(args: string[]): { command: string; args: string[] } {
	const script = process.argv[1];
	if (script && existsSync(script)) return { command: process.execPath, args: [script, ...args] };
	const exe = basename(process.execPath).toLowerCase();
	if (!/^(node|bun)(\.exe)?$/.test(exe)) return { command: process.execPath, args };
	return { command: "pi", args };
}

export function runChild(opts: {
	modelRef: string;
	effort: string;
	prompt: string;
	cwd: string;
	timeoutSec: number;
	signal?: AbortSignal;
	env?: NodeJS.ProcessEnv;
}): Promise<ChildResult> {
	// -ne: the child loads no extensions, so it does not route again or write its own traces.
	// PI_ROUTER_CHILD_EXTENSIONS (comma-separated paths) adds extensions back, e.g. a test provider.
	const extra = (process.env.PI_ROUTER_CHILD_EXTENSIONS ?? "").split(",").filter(Boolean).flatMap((p) => ["-e", p]);
	const args = ["-ne", ...extra, "--mode", "json", "-p", "--no-session", "--model", opts.modelRef, "--thinking", opts.effort, opts.prompt];
	const inv = piInvocation(args);
	return new Promise((resolve) => {
		const res: ChildResult = { exit: "completed", finalText: "", rows: [], stderr: "", turns: 0 };
		let buf = "";
		let done = false;
		const proc = spawn(inv.command, inv.args, { cwd: opts.cwd, shell: false, stdio: ["ignore", "pipe", "pipe"], env: opts.env ?? process.env });
		const timer = setTimeout(() => {
			res.exit = "timeout";
			proc.kill("SIGTERM");
		}, opts.timeoutSec * 1000);
		const onAbort = () => {
			res.exit = "aborted";
			proc.kill("SIGTERM");
		};
		opts.signal?.addEventListener("abort", onAbort, { once: true });
		const line = (l: string) => {
			if (!l.trim()) return;
			let ev: { type?: string; message?: Record<string, unknown> };
			try {
				ev = JSON.parse(l);
			} catch {
				return;
			}
			if (ev.type !== "message_end" || ev.message?.role !== "assistant") return;
			const m = ev.message as {
				provider: string;
				model: string;
				usage: {
					input: number;
					output: number;
					cacheRead: number;
					cacheWrite: number;
					cost?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; total?: number; totalFromProvider?: boolean };
				};
				content: { type: string; text?: string }[];
				timestamp: number;
				durationMs?: number;
				stopReason?: string;
			};
			res.turns++;
			res.rows.push({
				model: `${m.provider}/${m.model}`,
				provider: m.provider,
				input: m.usage.input,
				output: m.usage.output,
				cacheRead: m.usage.cacheRead,
				cacheWrite: m.usage.cacheWrite,
				costUsd: m.usage.cost?.total ?? 0,
				costSplit: m.usage.cost
					? {
							input: m.usage.cost.input ?? 0,
							output: m.usage.cost.output ?? 0,
							cacheRead: m.usage.cost.cacheRead ?? 0,
							cacheWrite: m.usage.cost.cacheWrite ?? 0,
						}
					: undefined,
				fromProvider: m.usage.cost?.totalFromProvider === true,
				timestamp: m.timestamp,
				durationMs: m.durationMs ?? null,
			});
			const text = m.content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n");
			if (text.trim()) res.finalText = text;
			if (m.stopReason === "error" && res.exit === "completed") res.exit = "failed";
		};
		proc.stdout.on("data", (d: Buffer) => {
			const parts = d.toString().split("\n");
			parts[0] = buf + parts[0];
			buf = parts.pop() ?? "";
			for (const p of parts) line(p);
		});
		proc.stderr.on("data", (d: Buffer) => {
			res.stderr = (res.stderr + d.toString()).slice(-8000);
		});
		const finish = (code: number | null) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			opts.signal?.removeEventListener("abort", onAbort);
			if (buf.trim()) line(buf);
			if (code !== 0 && res.exit === "completed") res.exit = "failed";
			resolve(res);
		};
		proc.on("close", finish);
		proc.on("error", (e) => {
			res.stderr += String(e);
			res.exit = "failed";
			finish(1);
		});
	});
}
