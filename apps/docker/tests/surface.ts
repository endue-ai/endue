// The surface wired as index.html lays it out, on a fake document (no jsdom), for the tests that
// press its keys and click its buttons: what the view hands the controller is recorded in `acts`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createView } from "../ui/view.js";
import { documentOf, type FakeNode } from "./fake-dom";
import { useEnglish } from "./words";

export const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
export const prefs = { query: "", sort: { key: "name", desc: false } };

export function surface() {
  useEnglish();
  const doc = documentOf(html);
  const acts: unknown[][] = [];
  const view = createView(doc, (...args) => acts.push(args));
  for (const name of ["containers", "compose", "images", "volumes", "networks"])
    view.prefs(name, prefs);
  const byId = (id: string) => doc.getElementById(id) as unknown as FakeNode;
  const cursor = () => byId("view").querySelector("div.is-cursor");
  return { doc, view, acts, byId, cursor };
}
