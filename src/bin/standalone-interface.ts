import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import type { Measure } from "../ui/types.ts";
import { installAuthInterface } from "./auth-interface.ts";
import type { AuthInterfaceApi } from "./auth-interface.ts";
import { installModelInterface } from "./model-interface.ts";
import type { ModelInterfaceApi } from "./model-interface.ts";
import { installResumeScreen } from "./session-interface.ts";
import type { SessionInterfaceApi } from "./session-interface.ts";
import { keepSessionChrome } from "./chrome-interface.ts";
import type { ChromeRuntimeApi } from "./chrome-interface.ts";
import type { SettingsHost } from "./config-interface.ts";
import { appearanceTheme } from "../lib/appearance.ts";

type Host = AuthInterfaceApi["InteractiveMode"]["prototype"] & ModelInterfaceApi["InteractiveMode"]["prototype"]
  & SessionInterfaceApi["InteractiveMode"]["prototype"] & ChromeRuntimeApi["InteractiveMode"]["prototype"] & SettingsHost & {
    customHeader?: object;
    customFooter?: object;
    rebindCurrentSession(options?: unknown): Promise<void>;
    themeController?: { applyFromSettings(): void; setThemeInstance(theme: unknown): void };
  };
type HeaderFactory = NonNullable<Parameters<ExtensionUIContext["setHeader"]>[0]>;

/** Only this stock CLI build has been exercised against the private screen controllers. */
export function supportsStockScreens(version: string, prototype: unknown): boolean {
  return version === "1.11.0" && !!prototype && [
    "setExtensionHeader", "setExtensionFooter", "setCustomEditorComponent", "resetExtensionUI", "rebindCurrentSession",
    "showModelSelector", "showSessionSelector", "showSelector", "showSettingsSelector", "disposeActiveSelector",
    "showLoginDialog", "showApiKeyLoginDialog", "showAmbientAuthDialog", "createExtensionUIContext",
  ].every(name => typeof Reflect.get(prototype as object, name) === "function");
}

/** Observe only this synchronous public call. Never leave a hook on Pi's class. */
export function mountStockHeader(ui: Pick<ExtensionUIContext, "setHeader">, prototype: object | undefined,
  version: string, factory: HeaderFactory): Host | undefined {
  const descriptor = prototype && Object.getOwnPropertyDescriptor(prototype, "setExtensionHeader");
  if (!prototype || !descriptor?.writable || !supportsStockScreens(version, prototype)) {
    ui.setHeader(factory);
    return;
  }
  let owner: Host | undefined;
  const observe = function (this: Host, callback: unknown) {
    if (callback === factory) owner = this;
    return descriptor.value.call(this, callback);
  };
  Object.defineProperty(prototype, "setExtensionHeader", { ...descriptor, value: observe });
  try { ui.setHeader(factory); }
  finally {
    if (Reflect.get(prototype, "setExtensionHeader") === observe) Object.defineProperty(prototype, "setExtensionHeader", descriptor);
  }
  return owner;
}

/** Restore only methods still owned by this extension, including on /reload. */
function replace<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const own = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, writable: true, value });
  return () => {
    if (target[key] !== value) return;
    if (own) Object.defineProperty(target, key, own);
    else Reflect.deleteProperty(target, key);
  };
}

// Pi resets the slots after session_shutdown and before the next extension binds.
// Retain the old view for one replacement only. If the next session has no Pi UI,
// release any remaining slots as soon as the new extensions have been bound.
function bridgeReplacement(host: Host) {
  const shadow = Object.create(host) as Host;
  keepSessionChrome({ InteractiveMode: { prototype: shadow } });
  const { customHeader, customFooter, editor, rebindCurrentSession } = host;
  const releaseReset = replace(host, "resetExtensionUI", () => {
    releaseReset();
    shadow.resetExtensionUI.call(host);
  });
  const releaseRebind = replace(host, "rebindCurrentSession", async (options) => {
    releaseRebind();
    releaseReset();
    try { await rebindCurrentSession.call(host, options); }
    finally {
      if (host.customHeader === customHeader) host.setExtensionHeader();
      if (host.customFooter === customFooter) host.setExtensionFooter();
      if (host.editor === editor) host.setCustomEditorComponent();
    }
  });
}

/** Install the same presentation adapters as the launcher on one terminal only.
 * The startup picker, shutdown, command policy and tool execution stay native. */
export function installStockScreens(host: Host, measure: Measure, version: string) {
  const shadow = Object.create(host) as Host;
  const api = { InteractiveMode: { prototype: shadow } };
  installModelInterface(api, measure, version);
  installResumeScreen(shadow, measure, version);
  installAuthInterface(api, measure, version);
  const restore: (() => void)[] = [];
  const { customHeader, customFooter, editor, themeController } = host;
  const dispose = () => { for (const undo of restore.splice(0).reverse()) undo(); };
  try {
    for (const key of ["showModelSelector", "showSessionSelector", "showSelector", "showLoginDialog",
      "showApiKeyLoginDialog", "showAmbientAuthDialog"] as const) {
      restore.push(replace(host, key, shadow[key]));
    }
    if (typeof themeController?.applyFromSettings === "function" && typeof themeController.setThemeInstance === "function") {
      const original = themeController.applyFromSettings;
      restore.push(replace(themeController, "applyFromSettings", () => {
        const result = original.call(themeController);
        const theme = appearanceTheme();
        if (theme) themeController.setThemeInstance(theme);
        return result;
      }));
    }
  } catch (error) { dispose(); throw error; }
  return (reason: string) => {
    dispose();
    if (["new", "resume", "fork"].includes(reason) && customHeader && customFooter
      && host.customHeader === customHeader && host.customFooter === customFooter && host.editor === editor) {
      bridgeReplacement(host);
    }
  };
}
