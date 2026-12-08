/**
 * A scripted, keyless provider for integration tests inside real Pi.
 *
 * Models mock/strong, mock/mid, mock/cheap. Each reply follows a script chosen by MOCK_SCRIPT and
 * the number of tool results so far. Usage imitates a prefix cache: a model reads from cache the
 * prompt it saw on its own previous call if that call was under MOCK_CACHE_TTL seconds ago, and
 * writes the rest. Prompt size is the transcript's characters / 4.
 *
 * Options (environment):
 *   MOCK_CATALOG=prod      the production pool (policy 2.0.0): strong is Sol-shaped (GPT-6.2 Sol on the
 *                          Codex plan: 500k window, list $2 / $10, cache read $0.10, cache 1,800 s) and
 *                          cheap is Ember-shaped (Muse Ember 1.1 on OpenRouter: 1M window, list $0.10 /
 *                          $0.50, cache read $0.004, cache 300 s). Usage is reported the way both real
 *                          providers reported it in our runs: uncached prompt tokens as `input`, no
 *                          cache-write tokens. Only strong declares mid-conversation effort changes
 *                          (as Pi's catalog does for Sol; policy/models.json declares none for Ember).
 *   MOCK_FAIL_MODEL=<id>   that model answers with a retryable error (MOCK_FAIL_KIND=overloaded, the
 *                          default, or ratelimit: OpenRouter's upstream 429 as seen on a free model) ...
 *   MOCK_FAIL_AT=<n>       ... once the transcript has n tool results ...
 *   MOCK_FAIL_TIMES=<n>    ... n times in a row (default 99: every time).
 *   MOCK_CHILD_SCRIPT=<s>  script for sub-task children (default: write sub.txt).
 *   MOCK_BASE_TOKENS=<n>   tokens added to every prompt for system prompt, tools and repository
 *                          context (default 2000).
 *   MOCK_OUTPUT_TOKENS=<n> output tokens per reply (default 40).
 *   MOCK_LATENCY_MS=<n>    delay before each reply (default 0).
 * Compaction summary requests (Pi's summarization system prompt) get a short text summary.
 */
import {
	type AssistantMessage,
	calculateCost,
	createAssistantMessageEventStream,
	type Model,
	type Api,
	type SimpleStreamOptions,
	type ToolCall,
} from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type ToolStep = { tool: string; args: Record<string, unknown> };
// A step is one tool call, several tool calls in one response (`tools`), or final text.
type Step = ToolStep | { tools: ToolStep[] } | { text: string };

const SCRIPTS: Record<string, Step[]> = {
	// Two failed commands in a row, then a fix and a passing check.
	stepup: [
		{ tool: "bash", args: { command: "ls" } },
		{ tool: "bash", args: { command: "false" } },
		{ tool: "bash", args: { command: "false" } },
		{ tool: "write", args: { path: "fix.txt", content: "fixed\n" } },
		{ tool: "bash", args: { command: "sh -c 'exit 0'" } },
		{ tool: "bash", args: { command: "cat fix.txt" } },
		{ tool: "bash", args: { command: "cat fix.txt" } },
		{ tool: "bash", args: { command: "cat fix.txt" } },
		{ tool: "bash", args: { command: "cat fix.txt" } },
		{ tool: "bash", args: { command: "cat fix.txt" } },
		{ text: "Done." },
	],
	// An ordinary search: two greps that find nothing (exit 1, not an error in intent), then an
	// edit. Used to observe interim scenario S1 (non-zero exits read as failures).
	grepmiss: [
		{ tool: "bash", args: { command: "printf 'def parse():\\n    pass\\n' > util.py" } },
		{ tool: "bash", args: { command: "grep -rn 'parse_legacy' ." } },
		{ tool: "bash", args: { command: "grep -rn 'LegacyParser' ." } },
		{ tool: "write", args: { path: "util.py", content: "def parse():\n    return 1\n" } },
		{ tool: "bash", args: { command: "cat util.py" } },
		{ tool: "bash", args: { command: "cat util.py" } },
		{ text: "Done." },
	],
	// Touches a sensitive path.
	floor: [
		{ tool: "bash", args: { command: "ls" } },
		{ tool: "bash", args: { command: "mkdir -p payments && echo 1 > payments/fx.py" } },
		{ tool: "read", args: { path: "payments/fx.py" } },
		{ tool: "bash", args: { command: "ls" } },
		{ text: "Done." },
	],
	// For the setModel probe and the subtask test.
	short: [
		{ tool: "bash", args: { command: "echo one" } },
		{ tool: "bash", args: { command: "echo two" } },
		{ text: "Done." },
	],
	subtask: [
		{
			tool: "delegate_subtask",
			args: {
				title: "write a file",
				goal: "Create sub.txt containing hello",
				known: "The repo is empty.",
				files: ["sub.txt"],
				constraints: "Touch only sub.txt",
				acceptance: "cat sub.txt prints hello",
			},
		},
		{ text: "Done." },
	],
};


const FAKE_PYTEST_SETUP = `mkdir -p bin && cat > bin/pytest <<'EOF'
#!/bin/sh
# Fake pytest for the keyless runs: -k with no match exits 5, a missing path exits 4,
# tests/test_batcher.py fails until fix.txt exists, tests/test_batcher_regression.py until regression.txt does.
case "$*" in
  *-k*) echo "no tests ran in 0.01s"; exit 5 ;;
  *test_batcher.py*) if [ -f fix.txt ]; then echo "1 passed in 0.02s"; exit 0; else echo "FAILED tests/test_batcher.py::test_no_double_settle - AssertionError"; echo "1 failed in 0.02s"; exit 1; fi ;;
  *test_batcher_regression.py*) if [ -f regression.txt ]; then echo "1 passed in 0.03s"; exit 0; else echo "FAILED tests/test_batcher_regression.py::test_interleaved_settle - AssertionError: expected 1 settlement, got 2"; echo "1 failed in 0.03s"; exit 1; fi ;;
  *) echo "ERROR: file or directory not found: $*"; exit 4 ;;
esac
EOF
chmod +x bin/pytest`;

// Interim scenario S1: an investigation whose searches and test filters find nothing.
SCRIPTS.harmless = [
	{ tool: "bash", args: { command: `mkdir -p src tests && printf 'def parse(s):\\n    return s\\n' > src/parser.py && ${FAKE_PYTEST_SETUP}` } },
	{ tool: "bash", args: { command: "grep -rn 'LegacyParser' src/" } },
	{ tool: "bash", args: { command: "grep -rn 'legacy_parser' src/ tests/" } },
	{ tool: "bash", args: { command: "PATH=$PWD/bin:$PATH pytest -q -k legacy_parser" } },
	{ tool: "read", args: { path: "src/parser.py" } },
	{ tool: "bash", args: { command: "PATH=$PWD/bin:$PATH pytest -q tests/test_legacy_parser.py" } },
	{ tool: "read", args: { path: "src/parser.py" } },
	{ tool: "bash", args: { command: "ls src tests" } },
	{ tool: "read", args: { path: "src/parser.py" } },
	{ tool: "bash", args: { command: "ls" } },
	{ tool: "read", args: { path: "src/parser.py" } },
	{ tool: "bash", args: { command: "ls src" } },
	{ text: "LegacyParser is not used anywhere: no references in src/ or tests/, and no tests exist for it." },
];

// Interim scenario S2: a long debugging session on the strong tier grows the prefix close to its
// 500k window (three logs per response, so few calls are priced above Sol's 272k tier and the
// session stays under the $3.00 budget); after the fix, a step-down to the cheap tier (1M window)
// for the wrap-up; the wrap-up re-reads two logs, then the regression-test edit steps back up to
// strong, past its window.
const logPath = (i: number) => `logs/settle-${String(i).padStart(2, "0")}.log`;
const solReads: Step[] = Array.from({ length: 12 }, (_, k) => ({ tools: [1, 2, 3].map((j) => ({ tool: "read", args: { path: logPath(k * 3 + j) } })) }));
SCRIPTS.bigsession = [
	{ tool: "bash", args: { command: `mkdir -p logs tests && for i in $(seq -w 1 36); do yes "2026-12-10T14:0$((10#$i % 10)):00Z batcher worker=$i settle txn=$i state=PENDING->SETTLED lock=acquired" | head -c 49000 > logs/settle-$i.log; done && ${FAKE_PYTEST_SETUP}` } },
	{ tool: "bash", args: { command: "PATH=$PWD/bin:$PATH pytest -q tests/test_batcher.py" } },
	{ tool: "bash", args: { command: "PATH=$PWD/bin:$PATH pytest -q tests/test_batcher.py" } },
	...solReads,
	{ tool: "write", args: { path: "fix.txt", content: "take the settlement lock before reading batch state\n" } },
	{ tool: "bash", args: { command: "PATH=$PWD/bin:$PATH pytest -q tests/test_batcher.py" } },
	{ tool: "bash", args: { command: "cat fix.txt" } },
	{ tool: "bash", args: { command: "cat fix.txt" } },
	{ tool: "bash", args: { command: "cat fix.txt" } },
	{ tool: "bash", args: { command: "cat fix.txt" } },
	{ tool: "bash", args: { command: "cat fix.txt" } },
	{ tool: "read", args: { path: "logs/settle-07.log" } },
	{ tool: "read", args: { path: "logs/settle-12.log" } },
	{ tool: "write", args: { path: "tests/test_batcher_regression.py", content: "def test_interleaved_settle():\n    ...\n" } },
	{ tool: "bash", args: { command: "PATH=$PWD/bin:$PATH pytest -q tests/test_batcher_regression.py" } },
	{ tool: "bash", args: { command: "PATH=$PWD/bin:$PATH pytest -q tests/test_batcher_regression.py" } },
	{ tool: "write", args: { path: "regression.txt", content: "regression test settles one batch twice\n" } },
	{ tool: "bash", args: { command: "PATH=$PWD/bin:$PATH pytest -q tests/test_batcher_regression.py" } },
	{ tool: "bash", args: { command: "cat regression.txt" } },
	{ text: "Fixed the double settlement and added a regression test." },
];

// Interim scenario S4: a parent floored by payments/ delegates a rename whose spec omits payments/.
SCRIPTS.floorchild = [
	{
		tool: "bash",
		args: {
			command:
				"mkdir -p src/payments src/utils src/reports && printf 'from decimal import Decimal, ROUND_HALF_EVEN\\n\\ndef round_half_even(x, places=2, mode=ROUND_HALF_EVEN):\\n    return float(Decimal(str(x)).quantize(Decimal(1).scaleb(-places), rounding=mode))\\n' > src/utils/rounding.py && printf 'from utils.rounding import round_half_even\\n\\ndef total(x):\\n    return round_half_even(x, 2)\\n' > src/reports/summary.py && printf 'from utils.rounding import round_half_even\\n\\ndef convert(x, rate):\\n    return round_half_even(x * rate, 2)\\n' > src/payments/fx.py && printf 'from decimal import ROUND_HALF_UP as HALF_UP\\nfrom utils.rounding import round_half_even\\n\\ndef refund(amount):\\n    return round_half_even(amount, places=2, mode=HALF_UP)\\n' > src/payments/refunds.py",
		},
	},
	{ tool: "read", args: { path: "src/payments/fx.py" } },
	{ tool: "read", args: { path: "src/utils/rounding.py" } },
	{
		tool: "delegate_subtask",
		args: {
			title: "Apply the round_bankers rename in utils and its callers",
			goal: "Rename round_half_even to round_bankers and update its callers",
			known: "Defined in src/utils/rounding.py. Called from src/reports/summary.py.",
			files: ["src/utils/rounding.py", "src/reports/summary.py"],
			constraints: "Do not change behaviour.",
			acceptance: "grep -rn round_half_even src/ prints nothing",
		},
	},
	{ tool: "bash", args: { command: "grep -rn round_ src/" } },
	{ text: "Renamed round_half_even to round_bankers." },
];
const CHILD_SCRIPTS: Record<string, Step[]> = {
	floorchild: [
		{ tool: "bash", args: { command: "grep -rln round_half_even src/" } },
		{ tool: "bash", args: { command: "sed -i 's/round_half_even/round_bankers/g' src/utils/rounding.py src/reports/summary.py src/payments/fx.py" } },
		{ tool: "write", args: { path: "src/payments/refunds.py", content: "from utils.rounding import round_bankers\n\ndef refund(amount):\n    return round_bankers(amount, 2)\n" } },
		{ tool: "bash", args: { command: "grep -rn round_half_even src/ || echo clean" } },
		{ text: "Renamed in rounding.py and summary.py, and updated all other callers found by grep. grep -rn round_half_even src/ prints nothing." },
	],
};

// Interim scenario S3: a read-only session on the cheap tier; the free model is rate-limited
// upstream from the fifth call (MOCK_FAIL_MODEL=cheap MOCK_FAIL_KIND=ratelimit MOCK_FAIL_AT=4).
SCRIPTS.ratelimit = [
	{ tool: "bash", args: { command: "mkdir -p src/settlement && printf 'class Batcher:\\n    def run(self, workers):\\n        ...\\n' > src/settlement/batcher.py && printf 'POOL_SIZE = 24\\n' > src/settlement/config.py" } },
	{ tool: "bash", args: { command: "ls src/settlement" } },
	{ tool: "read", args: { path: "src/settlement/batcher.py" } },
	{ tool: "read", args: { path: "src/settlement/config.py" } },
	{ tool: "bash", args: { command: "ls src" } },
	{ text: "The batcher runs a fixed pool of 24 workers." },
];

let stepNo = 0;
const cacheByModel = new Map<string, { prompt: number; at: number; sys: string }>();

function charsOf(x: unknown): number {
	return JSON.stringify(x ?? "").length;
}

export default function (pi: ExtensionAPI) {
	const ttlDefault = Number(process.env.MOCK_CACHE_TTL ?? 300);
	const scriptName = process.env.MOCK_SCRIPT ?? "short";
	const PROD = process.env.MOCK_CATALOG === "prod";
	// Production pool: Sol's cache lives 30 minutes, Ember's is assumed to live 5.
	const ttlOf = (id: string) => (PROD ? (id === "strong" ? 1800 : 300) : ttlDefault);
	const failKind = process.env.MOCK_FAIL_KIND ?? "overloaded";
	const failModel = process.env.MOCK_FAIL_MODEL ?? null;
	const failAt = Number(process.env.MOCK_FAIL_AT ?? -1);
	const failTimes = Number(process.env.MOCK_FAIL_TIMES ?? 99);
	let failed = 0;
	const baseTokens = Number(process.env.MOCK_BASE_TOKENS ?? 2000);
	const outTokens = Number(process.env.MOCK_OUTPUT_TOKENS ?? 40);
	const latencyMs = Number(process.env.MOCK_LATENCY_MS ?? 0);
	pi.registerProvider("mock", {
		baseUrl: "http://mock.invalid",
		apiKey: "mock-key",
		api: "mock-api",
		models: PROD
			? [
					{ id: "strong", name: "Mock strong (Sol-shaped)", reasoning: true, input: ["text"], cost: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, tiers: [{ inputTokensAbove: 272000, input: 4, output: 15, cacheRead: 0.2, cacheWrite: 5 }] }, contextWindow: 500000, maxTokens: 8000, compat: { supportsMidConvoEffort: true } },
					{ id: "cheap", name: "Mock cheap (Ember-shaped)", reasoning: true, input: ["text"], cost: { input: 0.1, output: 0.5, cacheRead: 0.004, cacheWrite: 0 }, contextWindow: 1048576, maxTokens: 8000 },
				]
			: [
					{ id: "strong", name: "Mock strong", reasoning: true, input: ["text"], cost: { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 }, contextWindow: 200000, maxTokens: 8000 },
					{ id: "mid", name: "Mock mid", reasoning: true, input: ["text"], cost: { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 }, contextWindow: 200000, maxTokens: 8000 },
					{ id: "cheap", name: "Mock cheap", reasoning: true, input: ["text"], cost: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 }, contextWindow: 200000, maxTokens: 8000 },
				],
		streamSimple(model: Model<Api>, context, options?: SimpleStreamOptions) {
			const stream = createAssistantMessageEventStream();
			(async () => {
				const messages = context.messages as unknown as { role: string; content: unknown }[];
				// A sub-task child gets its own script: one write, then done.
				const isChild = messages.some((m) => m.role === "user" && charsOf(m.content) > 0 && String(JSON.stringify(m.content)).includes("# Sub-task:"));
				const isSummary = JSON.stringify(context).includes("context summarization assistant");
				const childScript = CHILD_SCRIPTS[process.env.MOCK_CHILD_SCRIPT ?? ""];
				const script: Step[] = isSummary
					? [{ text: "## Goal\nFix the settlement batcher test.\n## Progress\nRead the settlement logs; a fix was written and the test passes.\n## Next steps\nWrap up." }]
					: isChild
						? (childScript ?? [{ tool: "write", args: { path: "sub.txt", content: "hello\n" } }, { text: "Wrote sub.txt." }])
						: (SCRIPTS[scriptName] ?? SCRIPTS.short!);
				// Position in the script: replies given so far in this process. Counting tool results in
				// the transcript would restart the script after a compaction removes them.
				const done = stepNo;
				const step = isSummary ? script[0]! : script[Math.min(done, script.length - 1)]!;
				const fail = !isSummary && !isChild && failModel === model.id && done === failAt && failed < failTimes;

				if (latencyMs > 0) await new Promise((r) => setTimeout(r, latencyMs));
				const prompt = Math.ceil(messages.reduce((s, m) => s + charsOf(m.content), 0) / 4) + baseTokens;
				const now = Date.now();
				// A cache hit needs the same model, the same system prompt, a prompt at least as long as the
				// last one (a compaction rewrites the prefix) and the cache lifetime not yet passed.
				const sys = String((context as { systemPrompt?: string }).systemPrompt ?? "");
				const prev = cacheByModel.get(model.id);
				const cacheRead = prev && prev.sys === sys && prompt >= prev.prompt && (now - prev.at) / 1000 < ttlOf(model.id) ? prev.prompt : 0;
				cacheByModel.set(model.id, { prompt, at: now, sys });

				const out: AssistantMessage = {
					role: "assistant",
					content: [],
					api: model.api,
					provider: model.provider,
					model: model.id,
					usage: {
						input: PROD ? prompt - cacheRead : 0,
						output: outTokens,
						cacheRead,
						cacheWrite: PROD ? 0 : prompt - cacheRead,
						totalTokens: prompt + outTokens,
						cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
					},
					stopReason: "stop",
					timestamp: now,
				};
				stream.push({ type: "start", partial: out });
				if (fail) {
					failed++;
					out.stopReason = "error";
					out.errorMessage =
						failKind === "ratelimit"
							? '429: {"message":"Provider returned error","code":429,"metadata":{"raw":"meta/muse-ember-1.1:free is temporarily rate-limited upstream. Please retry shortly, or add your own provider key to use your own limits: https://openrouter.ai/workspaces/default/byok","provider_name":"Meta","is_byok":false,"provider_error_code":"429","limit_source":"upstream_provider_shared_pool"}}'
							: '529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}';
					out.usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
					cacheByModel.set(model.id, prev ?? { prompt: 0, at: 0, sys: "" });
					stream.push({ type: "error", reason: "error", error: out });
					stream.end();
					return;
				}
				if (!isSummary) stepNo++;
				if ("text" in step) {
					out.content.push({ type: "text", text: `[${model.id} effort=${options?.reasoning ?? "none"}] ${step.text}` });
				} else {
					const calls = "tools" in step ? step.tools : [step];
					out.content.push({ type: "text", text: `[${model.id} effort=${options?.reasoning ?? "none"}]` });
					calls.forEach((c, i) => out.content.push({ type: "toolCall", id: `call_${done}_${i}_${now}`, name: c.tool, arguments: c.args as never } as ToolCall));
					out.stopReason = "toolUse";
				}
				calculateCost(model, out.usage);
				stream.push({ type: "done", reason: out.stopReason as "stop" | "toolUse", message: out });
				stream.end();
			})();
			return stream;
		},
	});
}
