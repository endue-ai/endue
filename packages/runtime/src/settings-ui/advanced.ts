/**
 * Settings › Advanced (ADR 0945): what a person seldom changes, kept out of the sections they use,
 * in the order its description names them. How quickly Eris answered (ADR 0611), how she is doing
 * against her targets (ADR 0666), the models that hear when the person has finished speaking (ADR
 * 0880) and find memories by their meaning (ADR 0994), the desk's settings no hand-written panel
 * shows (`declared.ts`), and init.yaml, the settings written by hand.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import { h } from "../shell/dom";
import { coreSettings, type DeclaredDeps } from "./declared";
import { LINE_END, MEANING, mountKeptModelSettings } from "./eris-kept-model";
import { erisLatency } from "./eris-latency";
import { mountMetricsSettings } from "./eris-metrics";
import { initFileRow } from "./init-file";

export interface AdvancedOptions {
  declared: DeclaredDeps;
  commands: Pick<Commands, "has" | "run">;
  bridge: BridgeClient;
}

export function mountAdvanced({ declared, commands, bridge }: AdvancedOptions): {
  el: HTMLElement;
  dispose(): void;
} {
  const { language } = declared;
  const metrics = mountMetricsSettings(declared.hub.settings, commands, language);
  // Where the desk can download them at all.
  const models = [LINE_END, MEANING]
    .filter(({ command }) => commands.has(command))
    .map((model) => mountKeptModelSettings({ model, commands, language }));
  const el = h(
    "div",
    { class: "settings-panel-body" },
    erisLatency(language),
    metrics.el,
    ...models.map(({ el }) => el),
    coreSettings(declared),
    initFileRow(bridge, language),
  );
  return {
    el,
    dispose: () => {
      metrics.dispose();
      for (const model of models) model.dispose();
    },
  };
}
