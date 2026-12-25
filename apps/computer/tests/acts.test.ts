// What an agent does, as the core says it in English (desk-computer's control/describe.rs): English
// reads the same, the other languages say it their way, and an act the app does not know stays.
import { expect, it } from "vitest";
import { actText } from "../ui/acts.js";
import { say, sayIn } from "./say";

const acts = [
  ...["click", "double-click", "triple-click"].flatMap((click) =>
    ["left", "right", "middle"].map((button) => `${click} ${button} at (120, 340)`),
  ),
  ...["down", "up", "left", "right"].flatMap((to) => [
    `scroll 1 line ${to}`,
    `scroll 3 lines ${to}`,
  ]),
  "scroll 3 lines down at (1.5, -2)",
  "move the pointer to (120, 340)",
  "drag from (1, 2) to (3, 4)",
  "press cmd+shift+p",
  "press cmd+a, then press cmd+c, then press ,",
  'type "a \\"quoted\\" word, then press x"',
  'type "a long one…" (200 characters)',
  "AXPress on element 0/3/1 of pid 412",
  "focus element 0 of pid 412",
  "unfocus element 0 of pid 412",
  'set element 0/3 of pid 412 to "name of pid 1 to x"',
  "launch com.apple.Notes",
  ...["activate", "hide", "quit", "force quit"].map((op) => `${op} the app of pid 412`),
];

it("reads in English as the core says it", () => {
  for (const act of acts) expect(actText(act, say)).toBe(act);
});

it("says every act in the desk's language", () => {
  for (const act of acts) expect(actText(act, sayIn("ja")), act).not.toBe(act);
  expect(actText("double-click left at (120, 340)", sayIn("de"))).toBe(
    "Doppelklick links bei (120, 340)",
  );
  expect(actText("press cmd+a, then press cmd+c", sayIn("de"))).toBe(
    "cmd+a drücken, dann cmd+c drücken",
  );
  expect(actText("scroll 1 line down", sayIn("de"))).toBe("1 Zeile nach unten scrollen");
});

it("shows an act it does not know as it came", () => {
  expect(actText("wink", sayIn("de"))).toBe("wink");
  expect(actText("", sayIn("de"))).toBe("");
});
