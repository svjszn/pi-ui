import type { ConfigPreferences, ExtraConfigPreferences } from "../lib/config-preferences.ts";
import type { SettingItem, SettingsListTheme } from "@earendil-works/pi-tui";

export interface SettingsHost {
  showSettingsSelector(): void;
  showSelector(create: (done: () => void) => { component: { getSettingsList(): NativeSettingsList } }): void;
}
interface NativeSettingsList {
  items: SettingItem[];
  updateValue(id: string, value: string): void;
  render(width: number): string[];
  handleInput(data: string): void;
  maxVisible: number;
  theme: SettingsListTheme;
  submenuComponent?: unknown;
  onChange(id: string, value: string): void;
}

/** Reuse every native item and save callback, without mounting the native menu. */
export function captureConfigPreferences(host: SettingsHost, extra?: ExtraConfigPreferences): ConfigPreferences {
  let list: NativeSettingsList | undefined, cancelled = false, pending: (() => void) | undefined;
  const originalSelector = host.showSelector;
  try {
    host.showSelector = (create) => { list = create(() => { cancelled = true; }).component.getSettingsList(); };
    host.showSettingsSelector();
  } finally { host.showSelector = originalSelector; }
  if (!list || typeof list.render !== "function" || typeof list.onChange !== "function") {
    throw new Error("Pi preferences are incompatible with the configuration screen.");
  }
  const settings = list;
  if (extra) {
    if (!Array.isArray(settings.items) || typeof settings.updateValue !== "function") {
      throw new Error("Pi preferences cannot accept additional configuration items.");
    }
    // The unfiltered list shares this array; subsequent searches use items too.
    settings.items.push(...extra.items);
  }
  const change = settings.onChange;
  settings.onChange = (id, value) => {
    if (extra?.items.some((item) => item.id === id)) {
      const saved = extra.onChange(id, value);
      if (saved !== undefined) settings.updateValue(id, saved);
      return;
    }
    // Changing renderers requires the overlay to close before invoking Pi's callback.
    if (id === "tui-mode") pending = () => change(id, value);
    else change(id, value);
  };
  return {
    get cancelled() { return cancelled; },
    get hasPendingChange() { return Boolean(pending); },
    applyPendingChange() { const apply = pending; pending = undefined; apply?.(); },
    handleInput: (data) => settings.handleInput(data),
    render(width, rows, theme) {
      settings.maxVisible = Math.max(1, rows - 7);
      settings.theme = {
        label: (text, selected) => theme.fg(selected ? "primary" : "muted", text),
        value: (text) => theme.fg("text", text), description: (text) => theme.fg("dim", text),
        cursor: theme.fg("primary", "› "), hint: (text) => theme.fg("dim", text),
      };
      // Native menus assume a minimum label width; the shared panel clips tiny terminals.
      const lines = settings.render(Math.max(40, width));
      // Submenus obtain their own native theme. Keep them monochrome as well.
      return settings.submenuComponent
        ? lines.map((line) => theme.fg("text", line.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")))
        : lines;
    },
    dispose() {
      // Cancel nested theme previews before leaving the preferences tab.
      for (let i = 0; settings.submenuComponent && i < 10; i++) settings.handleInput("\x1b");
    },
  };
}
