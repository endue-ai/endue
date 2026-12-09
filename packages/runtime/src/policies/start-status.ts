/**
 * How the desk's start went, for the log and the tests: the app prints it (`desk_ready`), and the
 * status line has it as `data-start`. A person reads on the line only that the start failed.
 */
import { tween } from "../clock";
import { moduleText } from "../i18n/messages";
import type { DeskContext } from "./context";
import en from "./messages/en.json";
import ko from "./messages/ko.json";

const FADE_MS = 240;
const text = moduleText("policies", { en, ko });

export interface StartStatus {
  /** The start is over, its core `reached` or not: the line comes into sight. */
  over(reached: boolean): void;
  status(): string;
}

export function startStatus(
  { bridge, clock, language }: Pick<DeskContext, "bridge" | "clock" | "language">,
  line: HTMLElement,
  desk: { say(text: string): void; reducedMotion(): boolean },
): StartStatus {
  let status = "";
  return {
    over(reached) {
      status = `endue ${reached ? "ready" : "cannot reach the core"} · bridge: ${bridge.adapterName}`;
      line.dataset.start = status;
      if (!reached) desk.say(text(language?.() ?? "en", "startFailed"));
      const durationMs = desk.reducedMotion() ? 0 : FADE_MS;
      void tween(clock, { from: 0, to: 1, durationMs }, (value) => {
        line.style.opacity = String(Math.round(value * 1000) / 1000);
      });
    },
    status: () => status,
  };
}
