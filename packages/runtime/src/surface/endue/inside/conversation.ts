import type { StudioThreadBridge } from "../../../bridge/types";
import type { ShellCtx } from "../../../shell/context";
import { h, render } from "../../../shell/dom";
import { text } from "../parts";
import { threadControl } from "../thread/controller";
import { messageRows, runRow } from "../thread/view";
import { button, words } from "./words";

export function frontDeskConversation(
  ctx: ShellCtx,
  spaceId: string,
  agentId: string,
  conversationId: string,
  bridge: StudioThreadBridge,
  back: () => void,
) {
  const el = h("section", { class: "endue-view", "data-space-conversation": conversationId });
  const rows = h("ol", { class: "thread-list" });
  const status = h("div", { class: "thread-run" });
  const earlier = button(text(ctx, "threadEarlier"), "older", () => void control.older());
  const field = h("textarea", {
    class: "desk-field",
    maxLength: 8000,
    rows: 3,
    "data-key": "follow-up",
    "aria-label": words(ctx, "reply"),
  });
  const submit = h("button", { type: "submit", class: "btn btn-primary" });
  const form = h(
    "form",
    {
      class: "endue-question",
      onSubmit: (event: Event) => {
        event.preventDefault();
        const t = control.thread();
        if (t.run && t.run.state !== "failed") {
          if (t.run.runId) void control.stop();
          return;
        }
        const draft = field.value.trim();
        if (!draft || t.reading || ctx.store.get().endue.state !== "ready") return;
        void control.send(draft).then(() => {
          if (!control.failure() && field.value.trim() === draft) field.value = "";
        });
      },
    },
    field,
    submit,
  );
  const opened = new Set<string>();
  const control = threadControl(ctx, agentId, bridge, draw, spaceId);
  const close = button(words(ctx, "back"), "space-back", back);
  el.append(close, earlier, rows, status, form);
  control.select(conversationId);

  function draw() {
    const t = control.thread();
    const options = {
      open: opened,
      toggle: (id: string) => {
        if (!opened.delete(id)) opened.add(id);
        draw();
      },
      retry: () => void control.retry(),
      failure: control.failure(),
      ask: control.ask,
    };
    render(rows, () => messageRows(ctx, t, options));
    render(status, () => [
      runRow(ctx, t, options),
      control.failure() &&
        !t.run &&
        button(text(ctx, "refresh"), "reload-conversation", () => {
          control.select(conversationId);
        }),
    ]);
    earlier.hidden = !t.hasMore;
    earlier.disabled = t.reading;
    const active = !!t.run && t.run.state !== "failed";
    submit.textContent = text(ctx, active ? "threadStop" : "threadSend");
    submit.disabled = active ? !t.run?.runId : t.reading || ctx.store.get().endue.state !== "ready";
    field.disabled = t.reading;
  }
  return { el, draw, dispose: () => control.dispose(), agentId };
}
