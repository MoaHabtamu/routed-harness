import assert from "node:assert/strict";
import { test } from "node:test";
import { extractFeatures, isTestCommand, pathsInCommand } from "../src/features.ts";
import { pathMatches } from "../src/policy/glob.ts";
import { assistant, result, transcript } from "./helpers.ts";

test("detects test commands", () => {
	for (const c of ["pytest -x", "python -m pytest tests/", "cd repo && npm test", "go test ./...", "cargo test", "tox -e py311"]) {
		assert.ok(isTestCommand(c), c);
	}
	for (const c of ["ls tests/", "cat pytest.ini", "grep -r test ."]) assert.ok(!isTestCommand(c), c);
});

test("counts failed commands, failing tests, edits and progress", () => {
	const f = extractFeatures(
		transcript("Fix the bug", [
			{ name: "read", args: { path: "pkg/a.py" } },
			{ name: "edit", args: { path: "pkg/a.py", edits: [] } },
			{ name: "bash", args: { command: "pytest tests/test_a.py" }, isError: true },
			{ name: "edit", args: { path: "pkg/a.py", edits: [] } },
			{ name: "bash", args: { command: "pytest tests/test_a.py" }, isError: true },
			{ name: "bash", args: { command: "python repro.py" }, isError: true },
		]),
	);
	assert.equal(f.callIndex, 6);
	assert.equal(f.editsTotal, 2);
	assert.equal(f.sameFileEditsMax, 2);
	assert.equal(f.hotFile, "pkg/a.py");
	assert.equal(f.failingTestRuns, 2);
	assert.equal(f.testRuns, 2);
	assert.equal(f.lastTestPassed, false);
	assert.equal(f.consecutiveFailedCommands, 3);
	assert.equal(f.callsWithoutProgress, 2);
	assert.equal(f.phase, "verify");
	assert.ok(f.filesTouched.includes("pkg/a.py"));
	assert.ok(f.filesTouched.includes("tests/test_a.py"));
});

test("a passing test resets failing runs and counts as progress", () => {
	const f = extractFeatures(
		transcript("Fix", [
			{ name: "bash", args: { command: "pytest" }, isError: true },
			{ name: "edit", args: { path: "a.py", edits: [] } },
			{ name: "bash", args: { command: "pytest" } },
		]),
	);
	assert.equal(f.failingTestRuns, 0);
	assert.equal(f.lastTestPassed, true);
	assert.equal(f.callsWithoutProgress, 0);
	assert.equal(f.phase, "verify");
});

test("prefix size comes from the provider's last reported input plus what came after", () => {
	const a = assistant([{ name: "read", args: { path: "x.py" } }], "anthropic/claude-opus-5-5", { input: 100, output: 50, cacheRead: 9000, cacheWrite: 900 });
	const msgs = [{ role: "user" as const, content: "task" }, a.msg, result(a.ids[0]!, "read", false, "x".repeat(4000))];
	const f = extractFeatures(msgs);
	assert.equal(f.prefixTokens, 100 + 9000 + 900 + 50 + 1000);
	assert.equal(f.newTokens, 1050);
});

test("thinking blocks are counted per model", () => {
	const msgs = [
		{ role: "user" as const, content: "t" },
		{ role: "assistant" as const, provider: "anthropic", model: "m", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, content: [{ type: "thinking", thinking: "hmm" }, { type: "text", text: "ok" }] },
	];
	assert.deepEqual(extractFeatures(msgs).thinkingBlocksByModel, { "anthropic/m": 1 });
});

test("paths in shell commands", () => {
	assert.deepEqual(pathsInCommand("cd src/payments && pytest tests/test_fx.py -k round").sort(), ["src/payments", "tests/test_fx.py"].sort());
});

test("sensitive glob matching", () => {
	assert.ok(pathMatches("**/payments/**", "payments/fx.py"));
	assert.ok(pathMatches("**/payments/**", "src/payments/fx.py"));
	assert.ok(pathMatches("**/payments/**", "src/payments"));
	assert.ok(!pathMatches("**/payments/**", "src/paymentsfoo/x.py"));
	assert.ok(pathMatches("**/auth/**", "/repo/app/auth/login.py"));
	assert.ok(pathMatches("**/*secret*", "config/secrets.yaml"));
});
