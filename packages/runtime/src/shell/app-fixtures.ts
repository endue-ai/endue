/** For tests: the built-in apps with their own manifests, as the runtime lists them. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AppInfo, AppManifest } from "@endue-ai/bridge";

const APPS = join(import.meta.dirname, "../../../../apps");

export function builtInApps(): AppInfo[] {
  return readdirSync(APPS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => {
      try {
        const manifest: AppManifest = JSON.parse(
          readFileSync(join(APPS, d.name, "app.json"), "utf8"),
        );
        return [{ id: manifest.id, manifest } as AppInfo];
      } catch {
        return [];
      }
    });
}
