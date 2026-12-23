import { getAgentDir, getPackageDir, SettingsManager, VERSION } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { reportCommand } from "../ui/report-command.ts";

export function registerReports(pi: ExtensionAPI) {
  const register = reportCommand(pi);
  register("usage", "Show usage limits for the active provider", async () => {
    const [{ fetchUsage }, { usageLines }] = await Promise.all([import("../lib/usage.ts"), import("../ui/command-views.ts")]);
    return { title: "Usage", renderBody: usageLines, load: (ctx, signal) => fetchUsage(ctx, { signal }) };
  });
  register("stats", "Show your local Pi activity calendar", async () => {
    const [{ readActivity }, { activityLines }] = await Promise.all([import("../lib/activity.ts"), import("../ui/command-views.ts")]);
    return { title: "Statistics", renderBody: activityLines, periods: ["all", "week", "month"],
      load: (ctx, signal) => readActivity({ agentDir: getAgentDir(), sessionManager: ctx.sessionManager, signal }) };
  });
  register("status", "Show Pi version, session, login, model, MCP servers, and tools", async () => {
    const [{ readStatus }, { statusLines }] = await Promise.all([import("../lib/status.ts"), import("../ui/status-view.ts")]);
    return { title: "Status", renderBody: statusLines,
      load: (ctx) => readStatus(ctx, pi, { version: VERSION, agentDir: getAgentDir(), packageDir: getPackageDir() }) };
  });
  register("context", "Show context usage, loaded instructions, skills, and tools", async () => {
    const [{ readContextReport }, { contextLines }] = await Promise.all([import("../lib/context.ts"), import("../ui/context-view.ts")]);
    return { title: "Context", renderBody: contextLines, load: (ctx) => {
      const settings = SettingsManager.create(ctx.cwd, getAgentDir(), { projectTrusted: ctx.isProjectTrusted() });
      return readContextReport(ctx, pi, settings);
    } };
  });
  return register;
}
