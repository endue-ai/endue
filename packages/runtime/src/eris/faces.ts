/**
 * A sub-agent's face (fleet.ts), a round badge that stays upright: its program's mark for a local
 * agent (marks.ts, ADR 0232), the picture endue AI handed over for an endue agent, else the initial
 * of its name. Her moons and the card beside her show the same one (`fleet.css`).
 */
import { h } from "../shell/dom";
import { localMark } from "../shell/marks";
import type { DeskState } from "../shell/state";
import { initialOf } from "../surface/endue/model";
import { ENDUE_AGENT_VIEW, facePicture } from "../system/endue-ids";
import { LOCAL_VIEW } from "../system/local-ids";
import type { Helper } from "./delegation";
import { faceKindOf, type SubAgent, subAgents } from "./fleet";
import type { MoonFace } from "./scene";
import "./fleet.css";

/** The badge of `sub`'s face, made from what `s` knows of it. */
export function faceOf(s: DeskState, sub: Pick<SubAgent, "agent" | "name" | "face">): HTMLElement {
  const picture = sub.face === "picture" ? facePicture(s.endue.pictures[sub.agent]) : undefined;
  const inner =
    sub.face === "claude" || sub.face === "codex"
      ? localMark(sub.face, 12)
      : picture
        ? h("img", { src: picture, alt: "", draggable: "false" })
        : initialOf(sub.name || sub.agent);
  const attrs = { "data-face": sub.face, "aria-hidden": "true" };
  return h("span", { class: "desk-avatar is-xs eris-face", ...attrs }, inner);
}

/** The face of the agent a delegated task went to, the same one its moon shows. */
export function helperFace(
  s: DeskState,
  row: Pick<Helper, "source" | "agent" | "name">,
): HTMLElement {
  const endue = row.source === "endue" ? s.endue.agents.find((a) => a.id === row.agent) : null;
  return faceOf(s, {
    agent: row.agent,
    name: endue?.name || row.name,
    face: faceKindOf(s, row.source, row.agent),
  });
}

/** Her moons now: a sub-agent at work each, with its face, made when its moon first shows. */
export function moonsOf(s: DeskState): MoonFace[] {
  return subAgents(s)
    .filter((sub) => sub.state === "running")
    .map((sub) => ({
      id: sub.id,
      look: sub.face,
      view: `${sub.source === "local" ? LOCAL_VIEW : ENDUE_AGENT_VIEW}${sub.agent}`,
      face: () => faceOf(s, sub),
    }));
}
