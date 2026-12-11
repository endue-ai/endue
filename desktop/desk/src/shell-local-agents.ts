import type { BridgeClient } from "@endue-ai/bridge";
import type { LocalAgentsBridge } from "@endue-ai/runtime";
import { pickNativeImages } from "./native-files";

const AGENTS = { scope: { permission: "agents:manage" } } as const;

export function localAgents(core: BridgeClient): LocalAgentsBridge {
  return {
    list: async () => (await core.call("agents.list", AGENTS)).agents,
    pickImages: pickNativeImages,
    archive: async (sessionId, archived) => {
      await core.call("agents.archive", { sessionId, archived, ...AGENTS });
    },
    models: async () => (await core.call("agents.models", AGENTS)).models,
    projectFiles: (root, directory) =>
      core.call("agents.projectFiles", { root, ...(directory ? { directory } : {}), ...AGENTS }),
    sessions: (agent, query = {}) => core.call("agents.sessions", { agent, ...query, ...AGENTS }),
    transcript: (agent, sessionId, limit) =>
      core.call("agents.transcript", {
        agent,
        sessionId,
        ...(limit === undefined ? {} : { limit }),
        ...AGENTS,
      }),
    import: (agent, from, sessionIds) =>
      core.call("agents.import", { agent, from, ...(sessionIds ? { sessionIds } : {}), ...AGENTS }),
    ask: async (ask) => (await core.call("agents.ask", { ...ask, ...AGENTS })).run,
    runs: async (agent) =>
      (await core.call("agents.runs", { ...(agent ? { agent } : {}), ...AGENTS })).runs,
    stop: async (runId) => (await core.call("agents.stop", { runId, ...AGENTS })).run,
    accounts: async () => (await core.call("agents.accounts", AGENTS)).accounts,
    usage: (ask) => core.call("agents.usage", { ...ask, ...AGENTS }),
    labelAccount: async (agent, account, label) =>
      (
        await core.call("agents.accounts.label", {
          agent,
          account,
          ...(label === undefined ? {} : { label }),
          ...AGENTS,
        })
      ).account,
    limits: async (ask = {}) => (await core.call("agents.limits", { ...ask, ...AGENTS })).limits,
    reporterPlan: (agent, account) =>
      core.call("agents.reporter.plan", { agent, account, ...AGENTS }),
    reporterInstall: (agent, account, before) =>
      core.call("agents.reporter.install", { agent, account, before, ...AGENTS }),
    reporterRemove: (agent, account) =>
      core.call("agents.reporter.remove", { agent, account, ...AGENTS }),
    onEvent: (listener) =>
      core.onEvent((event) => {
        if (event.event === "agents.run") listener({ kind: "run", data: event.data });
        else if (event.event === "agents.changed")
          listener({ kind: "changed", agent: event.data.agent });
        else if (event.event === "agents.usage.changed")
          listener({ kind: "usage", accounts: event.data.accounts });
        else if (event.event === "agents.limits.changed")
          listener({ kind: "limits", accounts: event.data.accounts });
      }),
  };
}
