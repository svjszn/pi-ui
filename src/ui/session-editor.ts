import { CustomEditor } from "@earendil-works/pi-coding-agent";
import { matchesKey } from "@earendil-works/pi-tui";
import { createEscapeExitEditor } from "./escape-exit.ts";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { hasModel } from "../lib/startup.ts";
import { isSessionReplaced, lastKnown } from "../lib/session-replacement.ts";
import { RunProgressTracker } from "../lib/run-progress.ts";

const key = Symbol.for("pi-extended-agent.session-editor");
const globals = globalThis as typeof globalThis & { [key]?: WeakMap<object, { dispose(): void }> };
const editors = globals[key] ??= new WeakMap();

export function registerEditor(pi: ExtensionAPI, options: {
  toggleMode?: () => void;
  stepEffort?: (pi: ExtensionAPI, ctx: ExtensionContext, direction: -1 | 1) => void;
  keepOnReplacement?: boolean;
  exitOnEscape?: boolean;
} = {}) {
  let editor: { dispose(): void; refreshRunProgress(): void } | undefined;
  const progress = new RunProgressTracker();
  const refresh = () => editor?.refreshRunProgress();
  pi.on("before_agent_start", (_event, ctx) => {
    if (ctx.mode === "tui") { progress.begin(); refresh(); }
  });
  pi.on("message_start", (event) => {
    if (event.message.role === "assistant") progress.startMessage();
  });
  pi.on("message_update", (event) => {
    if (event.message.role !== "assistant") return;
    const update = event.assistantMessageEvent;
    const delta = update.type === "text_delta" || update.type === "thinking_delta" || update.type === "toolcall_delta" ? update.delta : "";
    progress.update(delta, event.message.usage.output);
    refresh();
  });
  pi.on("message_end", (event) => {
    if (event.message.role === "assistant") { progress.endMessage(event.message); refresh(); }
  });
  pi.on("session_compact", (event) => { progress.addUsage(event.compactionEntry.usage); refresh(); });
  pi.on("agent_settled", () => { progress.reset(); refresh(); });
  pi.on("session_start", (_event, ctx) => {
    progress.reset();
    if (ctx.mode !== "tui") return;
    // The input stays mounted while the next session loads, and the context
    // that created it throws on every read once it is replaced.
    const session = {
      isIdle: lastKnown(() => ctx.isIdle(), true),
      hasPendingMessages: lastKnown(() => ctx.hasPendingMessages(), false),
      getRunProgress: () => progress.snapshot(),
      exitOnEscape: options.exitOnEscape ?? false,
    };
    const EscapeExitEditor = createEscapeExitEditor(CustomEditor, matchesKey, session, {
      // Pi reports "off" for its placeholder model; show nothing instead.
      getLevel: lastKnown(() => hasModel(ctx.model) ? pi.getThinkingLevel() : "", ""),
      step: options.stepEffort?.bind(undefined, pi, ctx),
    }, options.toggleMode);
    ctx.ui.setEditorComponent((tui, theme, keybindings) => {
      editor?.dispose();
      editors.get(tui)?.dispose();
      const next = new EscapeExitEditor(tui, theme, keybindings, { embedWorkingStatus: true });
      editors.set(tui, next);
      editor = next;
      return next;
    });
  });
  // A replacement keeps this input on screen until the next session mounts its
  // own: disposing it here would hand the gap back to Pi's own editor.
  pi.on("session_shutdown", (event) => {
    progress.reset(); refresh();
    if (options.keepOnReplacement && isSessionReplaced(event)) return;
    editor?.dispose(); editor = undefined;
  });
}
