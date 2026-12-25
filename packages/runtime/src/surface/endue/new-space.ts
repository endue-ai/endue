/** The native space creation form. The account token and the atomic write stay in the core. */
import { type ErrorPanel, failureLine } from "../../failure";
import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import { loadEndue, openEndueSpace } from "../../system/endue";
import { NEW_AGENT, runInAgents } from "../../system/endue-studio";
import type { Mounted, Where } from "../views";
import { offline, text } from "./parts";

const MAX_AGENTS = 10;

export function newSpaceBody(ctx: ShellCtx, where: Where): Mounted {
  const el = h("div", { class: "endue-new-space", "data-new-space": "" });
  let name = "";
  let goal = "";
  let chosen: string[] | undefined;
  let front = "";
  let busy = false;
  let trouble: ErrorPanel | undefined;
  let alive = true;
  let session = 0;
  let beforeNewAgent: Set<string> | undefined;
  const active = () => ctx.store.get().endue.agents.filter((a) => a.status === "active");

  function selection() {
    const agents = active();
    const available = new Set(agents.map((a) => a.id));
    const recent = ctx.store.get().endue.conversations.find((c) => available.has(c.agentId));
    const first = recent?.agentId ?? agents[0]?.id;
    const ids = chosen?.filter((id) => available.has(id)) ?? (first ? [first] : []);
    return { agents, ids, lead: ids.includes(front) ? front : ids[0] };
  }

  async function submit() {
    const create = ctx.bridge.studio?.createSpace;
    const { ids, lead } = selection();
    if (!create || busy || !name.trim() || !lead || ctx.store.get().endue.state !== "ready") return;
    busy = true;
    trouble = undefined;
    const generation = session;
    draw();
    try {
      const others = ids.filter((id) => id !== lead);
      const space = await create({
        name: name.trim(),
        ...(goal.trim() && { goal: goal.trim() }),
        frontAgentId: lead,
        ...(others.length && { participantAgentIds: others }),
      });
      if (session !== generation || ctx.store.get().endue.state === "off") return;
      if (!alive) {
        void loadEndue(ctx);
        return;
      }
      ctx.store.set((s) => ({
        endue: {
          ...s.endue,
          spaces: [space, ...s.endue.spaces.filter((old) => old.id !== space.id)],
        },
      }));
      name = goal = front = "";
      chosen = undefined;
      openEndueSpace(ctx, space.id);
    } catch (error) {
      if (alive && session === generation) {
        trouble = { title: text(ctx, "spaceCreateFailed"), error };
        if ((error as { code?: string } | null)?.code === "invalid_params") void loadEndue(ctx);
      }
    } finally {
      if (session === generation) busy = false;
      if (alive) draw();
    }
  }

  async function newAgent() {
    const generation = session;
    beforeNewAgent = new Set(active().map((a) => a.id));
    try {
      await runInAgents(ctx, NEW_AGENT);
    } catch (error) {
      if (!alive || session !== generation) return;
      beforeNewAgent = undefined;
      trouble = { title: text(ctx, "spaceAgentsFailed"), error };
      draw();
    }
  }

  async function returned() {
    const previous = beforeNewAgent;
    if (!previous) return;
    await loadEndue(ctx);
    if (!alive || previous !== beforeNewAgent) return;
    beforeNewAgent = undefined;
    const added = active().filter((a) => !previous.has(a.id));
    if (added.length === 1 && added[0]) {
      const id = added[0].id;
      if (!chosen) chosen = [id];
      else if (chosen.length < MAX_AGENTS && !chosen.includes(id)) chosen.push(id);
    }
    draw();
  }

  function draw() {
    if (!alive) return;
    const state = ctx.store.get().endue.state;
    const { ids, lead, agents } = selection();
    const button = (label: string, click: () => void) =>
      h(
        "button",
        { class: "btn btn-outline", type: "button", disabled: busy, onClick: click },
        label,
      );
    const submitButton = h(
      "button",
      { class: "btn btn-primary", type: "submit", disabled: busy || !name.trim() || !lead },
      text(ctx, busy ? "spaceCreating" : "spaceCreate"),
    );
    const nameField = h("input", {
      class: "desk-field",
      name: "name",
      "data-key": "space-name",
      required: true,
      maxlength: 120,
      value: name,
      disabled: busy,
      onInput: () => {
        name = nameField.value;
        submitButton.disabled = busy || !name.trim() || !lead;
      },
    });
    const goalField = h("input", {
      class: "desk-field",
      name: "goal",
      "data-key": "space-goal",
      maxlength: 300,
      value: goal,
      disabled: busy,
      onInput: () => {
        goal = goalField.value;
      },
    });
    const leadField = h(
      "select",
      {
        class: "desk-field",
        disabled: busy,
        "data-key": "space-front",
        onChange: () => {
          front = leadField.value;
        },
      },
      ids.map((id) =>
        h(
          "option",
          { value: id, selected: id === lead },
          agents.find((a) => a.id === id)?.name ?? id,
        ),
      ),
    );
    render(el, () => {
      if (!ctx.bridge.studio?.createSpace)
        return [h("p", { role: "status" }, text(ctx, "spaceOlderHost"))];
      if (state === "off")
        return [
          button(text(ctx, "spaceSignIn"), () => {
            void ctx.runtime.commands.run("desk.account.sign-in").catch((error: unknown) => {
              trouble = { error };
              draw();
            });
          }),
          trouble && failureLine(trouble),
        ];
      if (state === "loading") return [h("p", { role: "status" }, text(ctx, "reading"))];
      if (state === "offline") return [offline(ctx, () => void loadEndue(ctx))];
      return [
        h(
          "form",
          {
            class: "endue-question",
            onSubmit: (event: Event) => {
              event.preventDefault();
              void submit();
            },
          },
          h("label", { class: "desk-form-field" }, text(ctx, "spaceName"), nameField),
          h("label", { class: "desk-form-field" }, text(ctx, "spaceGoal"), goalField),
          agents.length
            ? h(
                "fieldset",
                { class: "desk-choices" },
                h("legend", {}, text(ctx, "spaceAgents")),
                agents.map((a) => {
                  const picked = ids.includes(a.id);
                  return h(
                    "label",
                    { class: "desk-choice" },
                    h("input", {
                      class: "desk-check",
                      type: "checkbox",
                      "data-key": `participant-${a.id}`,
                      checked: picked,
                      disabled: busy || (!picked && ids.length >= MAX_AGENTS),
                      onChange: () => {
                        chosen = picked ? ids.filter((id) => id !== a.id) : [...ids, a.id];
                        front = lead && chosen.includes(lead) ? lead : (chosen[0] ?? "");
                        draw();
                      },
                    }),
                    h("span", {}, a.name),
                  );
                }),
              )
            : h("p", {}, text(ctx, "spaceMissingAgents")),
          ids.length > 1 &&
            h("label", { class: "desk-form-field" }, text(ctx, "spaceFront"), leadField),
          button(text(ctx, "spaceCreateAgent"), () => void newAgent()),
          trouble && failureLine(trouble),
          submitButton,
        ),
      ];
    });
  }

  const off = ctx.store.watch(
    (s) => [s.endue.state, s.endue.agents, s.endue.conversations, s.lang],
    draw,
  );
  const focus = ctx.store.watch(
    (s) => s.focused === where.surface,
    (here) => {
      if (here) void returned();
    },
  );
  const account = ctx.bridge.account?.onChange((status) => {
    if (status.state !== "signed-out") return;
    session++;
    name = goal = front = "";
    trouble = undefined;
    chosen = beforeNewAgent = undefined;
    busy = false;
    draw();
  });
  draw();
  if (ctx.store.get().endue.state === "off") void loadEndue(ctx);
  return {
    el,
    off: () => {
      alive = false;
      off();
      focus();
      account?.();
    },
  };
}
