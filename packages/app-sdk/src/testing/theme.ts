import type { AppManifest } from "@endue-ai/bridge";
import builtInTheme from "../../../../apps/theme/app.json";
import type { Scheme } from "../../../ui/src/theme/index";

export type { AppManifest, ThemePackage } from "@endue-ai/bridge";
export { compileTheme, gate } from "../../../ui/src/theme/index";

/** The current built-in palette over which endue applies a theme's overrides. */
export function enduePalette(scheme: Scheme): Record<string, string> {
  const manifest: AppManifest = builtInTheme as AppManifest;
  const tokens = manifest.contributes?.themes?.find(
    (theme) => theme.id === `desk.theme.${scheme}`,
  )?.tokens;
  if (!tokens) throw new Error(`the endue palette for ${scheme} is missing`);
  return { ...tokens };
}
