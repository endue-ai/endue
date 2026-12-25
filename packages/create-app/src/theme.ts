// The files of a new theme: an app of kind theme (ADR 0056, ADR 0057) laid out like
// examples/app-hello-theme, with the palette in ./theme-palette and the README in ./theme-readme.

import type { AppManifest, ThemeMaterial } from "@endue-ai/bridge";
import exampleTest from "../../../examples/app-hello-theme/tests/theme.test.ts?raw";
import type { AppOptions } from "./template";
import { DARK, LIGHT } from "./theme-palette";
import { themeReadme } from "./theme-readme";

/** The licence a new theme starts with; the README asks the person to set their own. */
const LICENSE = "Apache-2.0";

/** Every file of the theme folder, keyed by its path relative to the folder. */
export function renderTheme(options: AppOptions): Record<string, string> {
  return {
    "app.json": manifest(options),
    "README.md": themeReadme(options, LICENSE),
    "tests/theme.test.ts": exampleTest,
  };
}

/** The material layer at its defaults: opaque, no blur or grain, 1px borders, the scheme's shadows. */
const MATERIAL: ThemeMaterial = { opacity: 1, blur: 0, noise: 0, border: 1, shadow: "soft" };

function manifest({ id, name, description }: AppOptions): string {
  const value: AppManifest = {
    id,
    name,
    version: "0.1.0",
    kind: "theme",
    ...(description === undefined ? {} : { description }),
    theme: {
      license: LICENSE,
      // The desk's own font stacks (@endue-ai/ui scale): put a font of the theme's first.
      type: {
        sans: '"Inter", "SUIT Variable", "SUIT", -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif',
        mono: '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace',
        scale: 1,
        tracking: 0,
      },
      shape: { radius: "soft", density: "comfortable" },
      motion: { personality: "smooth" },
      light: { colors: LIGHT, material: MATERIAL },
      dark: { colors: DARK, material: MATERIAL },
    },
  };
  return `${JSON.stringify(value, null, 2)}\n`;
}
