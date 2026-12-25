/** Agent-facing commands for the desk's declared preferences. */
import type { BridgeClient } from "@endue-ai/bridge";
import { SETTINGS_TOOLS } from "../agent-specs";
import { CommandError } from "../commands";
import { Preferences } from "../core/preferences";
import type { PolicyHub } from "../hub";
import { schemaFits } from "../settings";
import { PERSON_SETTINGS } from "./person-settings";
import { policyWords } from "./words";

const PRIVATE = "endue.terminal.env";

export function installSettingCommands(
  hub: PolicyHub,
  bridge: BridgeClient,
  say = policyWords(),
): Preferences {
  const { settings, commands } = hub;
  const preferences = new Preferences(settings, bridge);
  commands.define("desk.settings.get", {
    title: () => say("settingsGet"),
    owner: "desk",
    agent: SETTINGS_TOOLS.get,
    run(args) {
      const { key, prefix } = (args ?? {}) as { key?: string; prefix?: string };
      if (key !== undefined && prefix !== undefined)
        throw new CommandError("failed", "Give a key or a prefix");
      if (key !== undefined) {
        if (key === PRIVATE)
          throw new CommandError("failed", "The terminal environment is private");
        const entry = settings.describe(key);
        if (!entry) throw new CommandError("failed", `No declared setting ${key}`);
        return entry;
      }
      return settings
        .declaredKeys()
        .filter((name) => name !== PRIVATE && name.startsWith(prefix ?? ""))
        .map((name) => settings.describe(name));
    },
  });
  commands.define("desk.settings.set", {
    title: () => say("settingsSet"),
    owner: "desk",
    agent: SETTINGS_TOOLS.set,
    run(args) {
      const { key, value } = (args ?? {}) as { key?: string; value?: unknown };
      const declared = key && settings.declaration(key);
      if (!key || !declared) throw new CommandError("failed", `No declared setting ${key ?? ""}`);
      if (PERSON_SETTINGS.has(key))
        throw new CommandError("failed", `Use Settings to change ${key}`);
      if (!schemaFits(declared, value))
        throw new CommandError("failed", `Value does not fit the declared setting ${key}`);
      preferences.set(key, value);
      return settings.describe(key);
    },
  });
  return preferences;
}
