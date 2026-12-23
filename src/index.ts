import * as sdk from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { CURSOR_MARKER, matchesKey, SettingsList, stripTerminalSequences, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { captureConfigPreferences } from "./bin/config-interface.ts";
import { installStockScreens, mountStockHeader, supportsStockScreens } from "./bin/standalone-interface.ts";
import appearanceCommands from "./extensions/appearance.ts";
import { registerReports } from "./extensions/commands.ts";
import configCommand from "./extensions/config.ts";
import type { ExtraConfigPreferences } from "./lib/config-preferences.ts";
import { lastKnown } from "./lib/session-replacement.ts";
import { hasModel } from "./lib/startup.ts";
import { mountAppearanceTerminal } from "./ui/appearance.ts";
import { createHeader } from "./ui/chrome.ts";
import { contextPercent, contextTokens } from "./ui/context-format.ts";
import { createLogoHeader } from "./ui/logo-header.ts";
import { MODE_STATUS, modeStatus } from "./ui/mode-status.ts";
import { registerEditor } from "./ui/session-editor.ts";
import { createUiTheme } from "./ui/theme.ts";

const measure = { CURSOR_MARKER, matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi };

/** Keep the package's own preferences available without Pi's native settings controller. */
function appearancePreferences(extra?: ExtraConfigPreferences) {
  const theme = createUiTheme();
  let cancelled = false;
  const list = new SettingsList(extra?.items ?? [], 2, {
    label: (s, selected) => theme.fg(selected ? "primary" : "muted", s),
    description: s => theme.fg("dim", s), cursor: "› ", hint: s => theme.fg("muted", s), value: s => theme.fg("text", s),
  }, (id, value) => {
    const saved = extra?.onChange(id, value);
    if (saved !== undefined) list.updateValue(id, saved);
  }, () => { cancelled = true; }, { enableSearch: true });
  return {
    get cancelled() { return cancelled; }, hasPendingChange: false, applyPendingChange() {}, dispose() {},
    render: (width: number) => list.render(Math.max(40, width)), handleInput: (data: string) => list.handleInput(data),
  };
}

export default function piUi(pi: ExtensionAPI) {
  const { VERSION, InteractiveMode } = sdk;
  let host: ReturnType<typeof mountStockHeader>;
  let release: ReturnType<typeof installStockScreens> | undefined;
  appearanceCommands(pi);
  registerReports(pi);
  configCommand(pi, extra => host ? captureConfigPreferences(host, extra) : appearancePreferences(extra));
  registerEditor(pi);
  let terminal: ReturnType<typeof mountAppearanceTerminal> | undefined;
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    const prototype = InteractiveMode?.prototype;
    const info = {
      version: VERSION, getModel: lastKnown(() => ctx.model, undefined),
      getThinkingLevel: lastKnown(() => pi.getThinkingLevel(), ""), getCwd: lastKnown(() => ctx.cwd, process.cwd()),
      getToolsExpanded: lastKnown(() => ctx.ui.getToolsExpanded(), false),
    };
    host = mountStockHeader(ctx.ui, prototype, VERSION, (tui) => {
      terminal?.dispose();
      terminal = mountAppearanceTerminal(tui);
      return supportsStockScreens(VERSION, prototype) ? createHeader(tui, measure, info) : createLogoHeader(truncateToWidth, info);
    });
    ctx.ui.setFooter((_tui, _theme, data) => {
      const palette = createUiTheme();
      const readUsage = lastKnown(() => ctx.getContextUsage(), undefined);
      return {
        invalidate() {},
        render(width) {
          if (width < 1) return [];
          const clean = (s: string) => stripTerminalSequences(s).replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
          const statuses = data.getExtensionStatuses();
          const label = modeStatus(clean(statuses.get(MODE_STATUS) ?? ""));
          const other = [...statuses].filter(([key]) => key !== MODE_STATUS)
            .map(([, text]) => clean(text)).filter(Boolean).join(" · ");
          const usage = hasModel(info.getModel()) ? readUsage() : undefined;
          const left = label ? truncateToWidth("  " + label, width) : "";
          const space = width - visibleWidth(left) - 4;
          let context = "";
          if (usage?.contextWindow) {
            const percent = usage.percent === null ? "—" : contextPercent(usage.percent);
            const used = usage.tokens === null ? "—" : "~" + contextTokens(usage.tokens);
            context = [`${used} / ${contextTokens(usage.contextWindow)} · ${percent} context`, `${percent} ctx`]
              .find(text => visibleWidth(text) <= space) ?? "";
          }
          const extra = truncateToWidth(other, Math.max(0, space - visibleWidth(context) - (context ? 3 : 0)));
          const right = [extra, context].filter(Boolean).join(" · ");
          if (!right) return left ? [left] : [];
          const gap = width - visibleWidth(left) - visibleWidth(right) - 2;
          return [left + " ".repeat(gap) + palette.fg("dim", right) + "  "];
        },
      };
    });
    if (host) {
      try { release = installStockScreens(host, measure, VERSION); }
      catch { host = undefined; ctx.ui.notify("Pi UI could not attach the custom screens. Using Pi's native selectors.", "warning"); }
    }
  });
  pi.on("session_shutdown", (event) => {
    release?.(event.reason); release = undefined; host = undefined;
    terminal?.dispose(); terminal = undefined;
  });
}
