/**
 * Probe: does a model change made with pi.setModel() during an agent run take effect at the
 * next LLM call? After the first tool result, switch from mock/strong to mock/cheap and record
 * which model answers each call. Output: one JSON line per assistant message on stderr.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	let switched = false;
	pi.on("tool_result", async (_ev, ctx) => {
		if (switched) return;
		switched = true;
		const m = ctx.modelRegistry.find("mock", "cheap");
		const ok = m ? await pi.setModel(m) : false;
		process.stderr.write(`PROBE setModel(mock/cheap) during run -> ${ok}\n`);
	});
	pi.on("message_end", async (ev) => {
		const m = ev.message as { role: string; model?: string };
		if (m.role === "assistant") process.stderr.write(`PROBE assistant model=${m.model}\n`);
	});
}
