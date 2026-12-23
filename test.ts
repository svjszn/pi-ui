import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import * as measure from "@earendil-works/pi-tui";

const adapter = new URL("./dist/bin/standalone-interface.js", import.meta.url);
const { installStockScreens, mountStockHeader, supportsStockScreens } = await import(adapter.href) as
  typeof import("./src/bin/standalone-interface.js");

function stockFixture() {
  const released: string[] = [];
  const prototype = {
    showSelector() {}, showSessionSelector() {}, showModelSelector() {}, showSettingsSelector() {},
    showLoginDialog() {}, showAmbientAuthDialog() {}, showApiKeyLoginDialog() {},
    disposeActiveSelector() {}, createExtensionUIContext() {},
    setExtensionHeader(factory?: unknown) { if (!factory) released.push("header"); },
    setExtensionFooter() { released.push("footer"); },
    setCustomEditorComponent() { released.push("editor"); },
    resetExtensionUI() {
      this.setExtensionHeader(); this.setExtensionFooter(); this.setCustomEditorComponent();
      released.push("dialogs");
    },
    async rebindCurrentSession() {},
  };
  const owner = Object.assign(Object.create(prototype), { customHeader: {}, customFooter: {}, editor: {} }) as
    Parameters<typeof installStockScreens>[0];
  return { prototype, owner, released };
}

test("the private screen bridge is version gated, synchronous and reversible", () => {
  const { owner, prototype } = stockFixture();
  const original = prototype.setExtensionHeader;
  const factory = () => ({ render: () => [], invalidate() {} });
  let calls = 0;
  const ui = { setHeader(value: unknown) { calls++; owner.setExtensionHeader(value); } };
  assert.equal(supportsStockScreens("1.11.0", { ...prototype, showModelSelector: undefined }), false);
  assert.equal(mountStockHeader(ui, prototype, "1.12.0", factory), undefined);
  assert.equal(mountStockHeader(ui, prototype, "1.11.0", factory), owner);
  assert.equal(calls, 2);
  assert.equal(prototype.setExtensionHeader, original);
  assert.throws(() => mountStockHeader({ setHeader() { throw Error("failed"); } }, prototype, "1.11.0", factory));
  assert.equal(prototype.setExtensionHeader, original);
  const release = installStockScreens(owner, measure, "1.11.0");
  assert.notEqual(owner.showModelSelector, prototype.showModelSelector);
  const other = () => {};
  owner.showModelSelector = other;
  release("reload");
  assert.equal(owner.showModelSelector, other);
  assert.equal(owner.showSelector, prototype.showSelector);
  assert.equal(owner.showSessionSelector, prototype.showSessionSelector);
  assert.equal(owner.resetExtensionUI, prototype.resetExtensionUI);
});

test("a session switch releases unclaimed slots and preserves new owners even on failure", async () => {
  const { owner, prototype, released } = stockFixture();
  owner.rebindCurrentSession = async () => { owner.customHeader = {}; throw Error("fixture"); };
  const rebind = owner.rebindCurrentSession;
  installStockScreens(owner, measure, "1.11.0")("new");
  owner.resetExtensionUI();
  assert.deepEqual(released, ["dialogs"]);
  assert.equal(owner.resetExtensionUI, prototype.resetExtensionUI);
  await assert.rejects(owner.rebindCurrentSession(), /fixture/);
  assert.deepEqual(released, ["dialogs", "footer", "editor"]);
  assert.equal(owner.rebindCurrentSession, rebind);
});

test("stock Pi owns the tools and session while the package renders its UI slots", async t => {
  const profile = mkdtempSync(join(tmpdir(), "pi-ui-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = profile;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    rmSync(profile, { recursive: true, force: true });
  });
  const entry = new URL("./dist/index.js", import.meta.url);
  const { default: install } = await import(entry.href) as typeof import("./src/index.js");
  type Callback = (event: object, ctx: unknown) => void;
  const hooks = new Map<string, Callback[]>(), commands: string[] = [];
  install({
    on(name: string, handler: Callback) { hooks.set(name, [...(hooks.get(name) ?? []), handler]); },
    registerCommand(name: string) { commands.push(name); },
    getThinkingLevel: () => "medium",
  } as unknown as ExtensionAPI);
  assert.deepEqual(commands.sort(), ["color", "config", "context", "stats", "status", "theme", "usage"]);
  const emit = (name: string, ctx: unknown) => hooks.get(name)?.forEach(handler => handler({}, ctx));
  emit("session_start", { mode: "rpc" });
  type UI = ExtensionContext["ui"];
  let header: Parameters<UI["setHeader"]>[0], footer: Parameters<UI["setFooter"]>[0];
  let editor: Parameters<UI["setEditorComponent"]>[0];
  const sdk = import.meta.resolve("@earendil-works/pi-coding-agent");
  const { getThemeByName } = await import(new URL("./modes/interactive/theme/theme.js", sdk).href) as
    typeof import("./node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js");
  const theme = getThemeByName("dark");
  assert.ok(theme);
  const ctx = {
    mode: "tui", hasUI: true, cwd: profile, model: { id: "fixture", provider: "fixture" },
    getContextUsage: () => ({ tokens: 2000, contextWindow: 100000, percent: 2 }),
    ui: {
      theme, getTheme: getThemeByName, setTheme: () => ({ success: true }),
      setHeader(factory) { header = factory; }, setFooter(factory) { footer = factory; },
      setEditorComponent(factory) { editor = factory; }, notify: (message: string) => assert.fail(message),
    } satisfies Partial<UI>,
  };
  emit("session_start", ctx);
  assert.ok(header && footer && editor);
  const statuses = new Map<string, string>();
  const tui = { terminal: { write() {} }, requestRender() {} } as unknown as Parameters<typeof header>[0];
  const top = header(tui, theme);
  const bottom = footer(tui, theme, {
    getGitBranch: () => "main", getExtensionStatuses: () => statuses,
    onBranchChange: () => () => {}, getAvailableProviderCount: () => 1,
  });
  try {
    assert.match(stripTerminalSequences(top.render(80).join("")), /fixture with medium effort/);
    const row = () => stripTerminalSequences(bottom.render(80).join(""));
    assert.match(row(), /^ {40,}~2k \/ 100k · 2% context  $/);
    statuses.set("another-extension", "ready");
    assert.match(row(), /^ {30,}ready · .*2% context/);
    for (const [mode, rgb] of [["auto", "255;193;7"], ["plan", "78;186;101"], ["code", "177;185;249"]]) {
      statuses.set("pi-modes", `\x1b[31m${mode} mode\x1b[0m`);
      const line = bottom.render(80)[0];
      assert.ok(line.startsWith(`  \x1b[38;2;${rgb}m${mode} mode\x1b[39m`));
      assert.ok(!line.includes("\x1b[31m"));
      assert.match(row(), /ready · .*2% context/);
      assert.equal(visibleWidth(line), 80);
    }
    for (const width of [1, 8, 24, 40, 80]) {
      for (const row of [...top.render(width), ...bottom.render(width)]) assert.ok(visibleWidth(row) <= width);
    }
    statuses.clear();
    assert.doesNotMatch(row(), /main|fixture|mode/);
    ctx.model.provider = "unknown";
    assert.deepEqual(bottom.render(80), []);
    assert.match(stripTerminalSequences(top.render(80).join("")), /No model selected/);
  } finally {
    bottom.dispose?.();
    emit("session_shutdown", ctx);
  }
});
