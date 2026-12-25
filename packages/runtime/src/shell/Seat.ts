/**
 * Eris's seat at the top centre of the desk (ADR 0841). With `desk.shell.edges` `eris` the rail, her
 * task button, the run chips and the bell step aside (`edges.css`), and she holds what they said:
 * beside her orb the seat says how she stands in one sentence, the one her island says over other
 * apps (`eris/island.ts`, ADR 0832): whose question waits, in the warning tone; else who works,
 * with how much of that work has ended after it; else that she rests. One standing and one
 * sentence for both, so the desk and the island never disagree. A press runs her task panel's
 * command, and the panel drops from the seat. The seat is an overlay (`.popover`), a part the
 * compositor draws above every window and lets hear the pointer; the stylesheet shows it with
 * `eris` only. Nothing of it moves at rest: her orb turns nowhere but on the talk line.
 * During her spoken turn the seat says the turn instead (ADR 0871): what she hears, how far along
 * her thinking is, her answer, question or failure, in her gold or their tone (`data-turn`), as
 * long as the HUD over other apps would keep it; then how she stands again.
 */
import { asksFor } from "../eris/asks";
import { turnFor, turnLine } from "../eris/desk-turn";
import { atWork, islandNow } from "../eris/island";
import { erisOrb } from "../eris/orb";
import { runGesture } from "../gesture";
import type { ShellCtx } from "./context";
import { h } from "./dom";
import { erisEdge } from "./edges";
import { TASKS_COMMAND } from "./task-panel";

export function mountSeat(root: HTMLElement, ctx: ShellCtx): () => void {
  const doc = root.ownerDocument;
  const line = h("span", { class: "eris-seat-line" });
  const note = h("span", { class: "eris-seat-note" });
  const button = h(
    "button",
    {
      // The kit's quiet button, so the design system in force reaches its words.
      class: "btn eris-seat-button",
      type: "button",
      "data-key": "eris-seat",
      "aria-controls": "task-panel",
      // A command that fails says why (gesture.ts).
      onClick: () => void runGesture(ctx.runtime, TASKS_COMMAND),
    },
    erisOrb(doc),
    line,
  );
  const seat = h("div", { class: "popover eris-seat" }, button);
  root.append(seat);

  const asks = asksFor(ctx.store);
  const turn = turnFor(ctx.store);
  let open = ctx.store.get().taskPanel;
  const draw = () => {
    const s = ctx.store.get();
    const now = islandNow(s.lang, s, asks.list());
    const said = turnLine(turn.view(), {
      listening: ctx.tr("erisListening"),
      thinking: ctx.tr("erisThinking"),
    });
    seat.dataset.ring = now.standing.ring;
    if (said) seat.dataset.turn = said.turn;
    else delete seat.dataset.turn;
    seat.classList.toggle("is-open", s.taskPanel);
    // During her turn the seat says the turn alone; the count is the standing's.
    const detail = said ? undefined : now.detail;
    line.textContent = said?.line ?? now.line;
    note.textContent = detail ?? "";
    if (detail) button.append(note);
    else note.remove();
    // The sentence names her or who works; the title says what a press does.
    button.setAttribute("aria-label", [line.textContent, detail].filter(Boolean).join(" · "));
    button.setAttribute("aria-expanded", String(s.taskPanel));
    button.title = ctx.tr(s.taskPanel ? "taskPanelClose" : "taskPanelOpen");
    // Her panel closed from inside it (its close button, Escape): the focus comes back to the seat,
    // which opened it, while the seat is what shows.
    const held = doc.getElementById("task-panel")?.contains(doc.activeElement);
    if (open && !s.taskPanel && held && erisEdge(ctx.runtime.settings)) button.focus();
    open = s.taskPanel;
  };
  draw();
  const offs = [
    ctx.store.watch((s) => [atWork(s), s.helpers, s.taskPanel, s.lang], draw),
    asks.onChange(draw),
    turn.watch(draw),
  ];
  return () => {
    for (const off of offs) off();
    seat.remove();
  };
}
