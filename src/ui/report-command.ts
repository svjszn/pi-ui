import { VERSION } from "@earendil-works/pi-coding-agent";
import { CURSOR_MARKER, matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { PanelOptions, Period } from "./command-panel.ts";
import type { Palette } from "./types.ts";
import { errorMessage } from "../lib/errors.ts";

interface CommandDefinition<T> {
  title: string; periods?: Period[];
  renderBody: PanelOptions<T>["renderBody"];
  load(ctx: ExtensionCommandContext, signal?: AbortSignal, tuiMode?: string): T | Promise<T>;
}

export function reportCommand(pi: ExtensionAPI) {
  return function register<T>(name: string, description: string, loadDefinition: () => Promise<CommandDefinition<T>>) {
    pi.registerCommand(name, {
      description,
      handler: async (_args, ctx) => {
        const definition = await loadDefinition();
        if (ctx.mode === "tui") {
          const [{ createCommandPanel }, { createUiTheme }, { createLogoHeader }] = await Promise.all([
            import("./command-panel.ts"), import("./theme.ts"), import("./logo-header.ts"),
          ]);
          await ctx.ui.custom((tui, nativeTheme, _keybindings, done) => {
            const theme = createUiTheme({ mode: nativeTheme.appearance });
            const header = createLogoHeader(truncateToWidth, {
              version: VERSION, getModel: () => ctx.model, getThinkingLevel: () => pi.getThinkingLevel(), getCwd: () => ctx.cwd,
            }, theme);
            const footer = tui.children.at(-1);
            return createCommandPanel({
              title: definition.title, tui, theme, done, periods: definition.periods,
              measure: { CURSOR_MARKER, matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi },
              load: (signal) => definition.load(ctx, signal, tui.mode), renderBody: definition.renderBody,
              renderHeader: (width) => header.render(width), renderFooter: (width) => footer?.render(width),
            });
          }, { overlay: true, overlayOptions: { width: "100%", maxHeight: "100%", row: 0, col: 0, margin: 0 } });
          return;
        }
        try {
          const data = await definition.load(ctx, ctx.signal);
          const plainTheme: Palette = { fg: (_color, value) => value, bold: (value) => value };
          const output = [definition.title, ...definition.renderBody(data, 72, plainTheme, { matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi }, { period: "all" })].join("\n");
          if (ctx.hasUI) ctx.ui.notify(output, "info");
          else console.error(output);
        } catch (error) {
          if (ctx.hasUI) ctx.ui.notify(errorMessage(error), "error");
          else console.error(errorMessage(error));
        }
      },
    });
  };
}
