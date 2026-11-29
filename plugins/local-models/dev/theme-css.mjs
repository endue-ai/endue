// The preview's themes: what the desk would set on the page, read from plugins/theme.
import { readFile } from "node:fs/promises";

const THEMES = new URL("../../theme/plugin.json", import.meta.url);

/** A theme of plugins/theme as the custom properties the desk would set on the page. */
export async function themeCss(/** @type {string} */ id) {
  const manifest = JSON.parse(await readFile(THEMES, "utf8"));
  const theme = (manifest.contributes?.themes ?? []).find(
    (/** @type {{ id: string }} */ t) => t.id === id,
  );
  if (!theme) return "";
  const prop = (/** @type {string} */ name) =>
    `--desk-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace(/([a-z])(\d)/g, "$1-$2")}`;
  return `:root {\n${Object.entries(theme.tokens ?? {})
    .map(([k, v]) => `  ${prop(k)}: ${v};`)
    .join("\n")}\n}\n`;
}
