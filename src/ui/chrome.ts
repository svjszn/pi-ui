import { createChatStyle } from "./chat.ts";
import { shareTranscriptFrame } from "../bin/transcript-interface.ts";
import type { HeaderTui, Palette } from "./types.ts";
import type { Terminal, truncateToWidth as truncate } from "@earendil-works/pi-tui";
import type { ContextSummary } from "../lib/context.ts";
import { contextTokens, contextPercent } from "./context-format.ts";
import { permissionFooter } from "../lib/permissions.ts";
import { createLogoHeader } from "./logo-header.ts";
import type { HeaderInfo } from "./logo-header.ts";
import type { PermissionMode } from "../lib/permissions.ts";
import { createUiTheme } from "./theme.ts";

type HeaderMeasure = { truncateToWidth: typeof truncate };

/** Session-owned terminal chrome; never change the user's terminal settings. */
export function pinTerminalTitle(terminal: Pick<Terminal, "setTitle"> & Partial<Pick<Terminal, "setProgress">>, platform = process.platform) {
  const original = terminal.setTitle;
  const originalProgress = terminal.setProgress;
  let disposed = false;
  const refresh = () => { if (!disposed) original.call(terminal, "Pi Coding Agent"); };
  const setTitle = () => refresh();
  const quietProgress = (_active: boolean) => {};
  terminal.setTitle = setTitle;
  if (platform === "win32" && originalProgress) {
    // Stop an existing keepalive before suppressing future OSC 9;4 signals.
    originalProgress.call(terminal, false);
    terminal.setProgress = quietProgress;
  }
  refresh();
  return Object.assign(() => {
    if (disposed) return;
    disposed = true;
    if (terminal.setTitle === setTitle) terminal.setTitle = original;
    if (terminal.setProgress === quietProgress) terminal.setProgress = originalProgress;
  }, { refresh });
}

/** The header owns the shared appearance palette; it never renders with the native theme. */
export function createHeader(tui: HeaderTui, { truncateToWidth }: HeaderMeasure, info: HeaderInfo) {
  const logo = createLogoHeader(truncateToWidth, info);
  const chatStyle = createChatStyle(() => tui.requestRender?.(), info.getToolsExpanded);
  // Install before the first document frame, not from inside header.render().
  // Pi mounts the document with its header container first and chat last.
  const document = tui.children?.find((component) => Array.isArray(component.children?.[0]?.children));
  const resources = document?.children?.length === 3 ? document.children[1] : undefined;
  const restoreFrame = tui.mode === "fullscreen" && document ? shareTranscriptFrame(document, resources) : undefined;
  const header = {
    invalidate() {},
    dispose() {
      restoreFrame?.();
      chatStyle.dispose();
    },
    render(width: number): string[] {
      const lines = logo.render(width);
      // Command overlays reuse the header without mounting a chat document.
      if (!Array.isArray(tui.children)) return lines;
      // Short conversations need flexible space above them. In fullscreen the
      // document adapter shares these measurements with the real render, so
      // counting chat rows no longer renders its messages a second time.
      const document = tui.children.find((component) =>
        component.children?.some((child) => child.children?.includes(header)),
      );
      if (!document?.children) return lines;
      const headerContainer = document.children.find((child) => child.children?.includes(header));
      const chat = document.children.at(-1);
      if (chat !== headerContainer && Array.isArray(chat?.children)) chatStyle.apply({ children: chat.children }, width);
      if (tui.mode !== "fullscreen" || !tui.terminal) return lines;
      let occupied = 0;
      for (const component of tui.children) {
        if (component !== document) occupied += component.render(tui.terminal.columns).length;
      }
      for (const component of document.children) {
        if (component !== headerContainer && component !== resources) occupied += component.render(width).length;
      }
      for (const component of headerContainer?.children || []) {
        if (component !== header) occupied += component.render(width).length;
      }
      const gap = Math.max(0, tui.terminal.rows - occupied - lines.length);
      return [...lines, ...Array(gap).fill("")];
    },
  };
  return header;
}

export function createFooter(_ctx: unknown, _tui: unknown, theme: Palette, _footerData: unknown, { truncateToWidth }: HeaderMeasure,
  getContext?: () => ContextSummary | undefined, getPermissions?: () => PermissionMode, getPlanning?: () => boolean, getCodeMode?: () => boolean) {
  const palette = createUiTheme();
  return {
    invalidate() {},
    dispose() {},
    render(width: number) {
      if (width < 1) return [];
      const planning = getPlanning?.() === true;
      const codeMode = getCodeMode?.() === true;
      const permissions = getPermissions?.() ?? "allow";
      const modeLabel = planning ? "plan mode" : codeMode ? "code mode" : permissionFooter(permissions);
      const modeColor = planning ? "effortMedium" : codeMode ? "effortHigh" : permissions === "allow" ? "effortLow" : "dim";
      const left = `  ${palette.fg(modeColor, modeLabel)}`;
      const usage = getContext?.();
      if (!usage) return [truncateToWidth(left, width)];
      const percent = usage.percent === null ? "—" : contextPercent(usage.percent);
      const used = usage.tokens === null ? "—" : `~${contextTokens(usage.tokens)}`;
      const full = usage.tokens === null
        ? usage.contextWindow ? `— / ${contextTokens(usage.contextWindow)} context` : "context —"
        : `${used}${usage.contextWindow ? ` / ${contextTokens(usage.contextWindow)}` : ""}${usage.percent !== null ? ` · ${percent}` : ""} context`;
      for (const right of [full, `${percent} context`, `${percent} ctx`]) {
        const gap = width - (modeLabel.length + 2) - right.length - 2;
        if (gap >= 2) return [left + " ".repeat(gap) + theme.fg("dim", right) + "  "];
      }
      return [truncateToWidth(left, width)];
    },
  };
}
