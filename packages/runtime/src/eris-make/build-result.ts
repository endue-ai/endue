/**
 * What a build's folder holds, read as Eris's own app is (ADR 0952): make.json and the page parts
 * become make's arguments, under the name the person approved, and pass the same check (`readMake`,
 * then `appOf`, which holds the marks what it reaches asks); or the reasons the check refuses
 * them, which go back to the agent. Pure.
 */
import type { AppBuildReadResult, AppManifest, AppSaveFile } from "@endue-ai/bridge";
import { type MakeArgs, readMake } from "./model";

/** What make.json may say: the rest of make's arguments are the desk's or the page's. */
const TAKEN = new Set(["description", "icon", "width", "height", "commands", "permissions"]);

export type BuildResult = { made: MakeArgs; bytes: number } | { reasons: string[] };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The app `read` holds, named `name` and described by `summary` unless make.json says more. */
export function resultOf(read: AppBuildReadResult, name: string, summary: string): BuildResult {
  const reasons = read.skipped.map((skip) => `${skip.path} was not read: ${skip.why}.`);
  const file = (path: string) => read.files.find((f) => f.path === path)?.text;
  let meta: Record<string, unknown> = {};
  const json = file("make.json");
  if (json !== undefined) {
    try {
      const parsed: unknown = JSON.parse(json);
      if (isObject(parsed)) meta = parsed;
      else reasons.push("make.json is not a JSON object.");
    } catch (error) {
      reasons.push(`make.json is not JSON: ${error instanceof Error ? error.message : error}.`);
    }
  }
  for (const key of Object.keys(meta))
    if (key !== "name" && !TAKEN.has(key))
      reasons.push(`make.json says ${key}, which the desk does not take.`);
  const [html, css, js] = [file("index.html"), file("style.css"), file("script.js")];
  if (!html?.trim() && !js?.trim()) reasons.push("index.html is missing: write the page there.");
  if (reasons.length) return { reasons };
  const given: Record<string, unknown> = { description: summary };
  for (const key of TAKEN) if (meta[key] !== undefined) given[key] = meta[key];
  try {
    const made = readMake({ ...given, name, html, css, js });
    const bytes = [html, css, js].reduce((sum, part) => sum + new Blob([part ?? ""]).size, 0);
    return { made, bytes };
  } catch (error) {
    return { reasons: [error instanceof Error ? error.message : String(error)] };
  }
}

/** The files of an app as `current/` gives them to the agent: what it declares, and its page. */
export function seedOf(manifest: AppManifest, files: readonly AppSaveFile[]): AppSaveFile[] {
  const page = files.filter((f) => !f.path.includes("..")).slice(0, 63);
  return [{ path: "app.json", text: JSON.stringify(manifest, null, 2) }, ...page];
}
