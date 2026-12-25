/**
 * The parts of her answer the person acts in (ADR 0875): a checklist whose boxes stay ticked, steps
 * gone through one at a time, choices picked (one with a line sends it to her with the choice in
 * it), chips that send her a next line, and tabs that each hold a few parts. What the person did
 * is kept with the answer (`answers.ts`), so it stays wherever the answer shows and Eris hears it
 * with the next line. Controls are the kit's: `desk-check`, `btn`, `menu-item`, `desk-chip`,
 * `segment`.
 */
import "./sheets";
import { inline } from "../eris/prose";
import { h } from "../shell/dom";
import { icon } from "../shell/icons";
import type { Did } from "./answers";
import type { Block } from "./blocks";
import type { Hooks } from "./render";

type Render = (blocks: readonly Block[], did: Did, hooks: Hooks, at?: string) => HTMLElement[];

function checklistOf(
  block: Extract<Block, { type: "checklist" }>,
  did: Did,
  hooks: Hooks,
  part: string,
) {
  const kept = did[part];
  const done = block.items.map((item, i) => (Array.isArray(kept) ? !!kept[i] : !!item.done));
  return h(
    "ul",
    { class: "desk-ticks" },
    ...block.items.map((item, i) => {
      const box = h("input", {
        class: "desk-check",
        type: "checkbox",
        ...(done[i] ? { checked: true } : {}),
        onChange: (e: Event) => {
          done[i] = (e.target as HTMLInputElement).checked;
          hooks.did(part, [...done]);
        },
      });
      return h(
        "li",
        {},
        h(
          "label",
          { class: "desk-tick-row" },
          box,
          h("span", { class: "desk-tick", "aria-hidden": "true" }, icon("check", 14)),
          h("span", { class: "desk-tick-text" }, ...inline(document, item.text)),
        ),
      );
    }),
  );
}

/**
 * Steps on one line down: the one the person is on open with its text, the ones before it checked.
 * Previous, next and a press on a step's name move along it.
 */
function stepsOf(block: Extract<Block, { type: "steps" }>, did: Did, hooks: Hooks, part: string) {
  const last = block.items.length - 1;
  let on = typeof did[part] === "number" ? Math.min(Number(did[part]), last) : 0;
  const count = h("span", { class: "desk-steps-count", "aria-live": "polite" });
  const rows = block.items.map((step, i) => {
    const node = h("span", { class: "desk-step-node", "aria-hidden": "true" });
    const name = h(
      "button",
      { class: "menu-item desk-step-name", type: "button", onClick: () => go(i) },
      node,
      h("span", { class: "desk-step-title" }, ...inline(document, step.title)),
    );
    const text = step.text
      ? h("div", { class: "desk-step-text" }, h("p", {}, ...inline(document, step.text)))
      : null;
    return { node, name, text, el: h("li", { class: "desk-step" }, name, text) };
  });
  const prev = h(
    "button",
    { class: "btn btn-xs desk-steps-prev", type: "button", onClick: () => go(on - 1) },
    hooks.words.prev,
  );
  const next = h(
    "button",
    { class: "btn btn-xs btn-primary desk-steps-next", type: "button", onClick: () => go(on + 1) },
    hooks.words.next,
  );
  const draw = () => {
    count.textContent = hooks.words.stepOf
      .replace("{n}", String(on + 1))
      .replace("{m}", String(block.items.length));
    rows.forEach(({ node, name, text, el }, i) => {
      node.replaceChildren(i < on ? icon("check", 14) : String(i + 1));
      el.toggleAttribute("data-done", i < on);
      if (i === on) el.setAttribute("aria-current", "step");
      else el.removeAttribute("aria-current");
      // The text of another step is not there to read, though it stays for the way it opens.
      if (!text) return;
      name.setAttribute("aria-expanded", String(i === on));
      text.toggleAttribute("inert", i !== on);
    });
    prev.disabled = on === 0;
    next.disabled = on === last;
  };
  const go = (at: number) => {
    const to = Math.max(0, Math.min(last, at));
    if (to === on) return;
    on = to;
    draw();
    hooks.did(part, on);
  };
  draw();
  return h(
    "div",
    { class: "desk-steps" },
    h("ol", { class: "desk-steps-list" }, ...rows.map((row) => row.el)),
    h("div", { class: "desk-steps-nav" }, count, prev, next),
  );
}

function choicesOf(
  block: Extract<Block, { type: "choices" }>,
  did: Did,
  hooks: Hooks,
  part: string,
) {
  const picked = typeof did[part] === "string" ? did[part] : "";
  const chips = block.items.map((choice) =>
    h(
      "button",
      {
        class: "desk-chip",
        type: "button",
        "aria-pressed": String(choice === picked),
        onClick: () => {
          for (const chip of chips)
            chip.setAttribute("aria-pressed", String(chip === pressed(choice)));
          hooks.did(part, choice);
          if (block.say) hooks.say(block.say.replaceAll("{choice}", choice));
        },
      },
      choice,
    ),
  );
  const pressed = (choice: string) => chips[block.items.indexOf(choice)];
  return h("div", { class: "desk-replies", role: "group" }, ...chips);
}

function actionsOf(block: Extract<Block, { type: "actions" }>, hooks: Hooks) {
  return h(
    "div",
    { class: "desk-replies" },
    ...block.items.map((action) =>
      h(
        "button",
        {
          class: "desk-chip",
          type: "button",
          title: action.say,
          onClick: () => hooks.say(action.say),
        },
        action.title,
        icon("arrow-up", 14),
      ),
    ),
  );
}

function tabsOf(
  block: Extract<Block, { type: "tabs" }>,
  did: Did,
  hooks: Hooks,
  part: string,
  render: Render,
) {
  let on = typeof did[part] === "number" ? Math.min(Number(did[part]), block.items.length - 1) : 0;
  const panel = h("div", { role: "tabpanel" });
  const tabs = block.items.map((tab, i) =>
    h(
      "button",
      {
        class: "segment",
        type: "button",
        role: "tab",
        onClick: () => {
          if (on === i) return;
          on = i;
          draw();
          hooks.did(part, on);
        },
      },
      tab.title,
    ),
  );
  const draw = () => {
    tabs.forEach((tab, i) => {
      tab.classList.toggle("is-selected", i === on);
      tab.setAttribute("aria-selected", String(i === on));
    });
    const tab = block.items[on];
    panel.replaceChildren(...(tab ? render(tab.blocks, did, hooks, `${part}.${on}.`) : []));
  };
  draw();
  return h(
    "div",
    { class: "desk-answer-tabs" },
    h("div", { class: "segmented", role: "tablist" }, ...tabs),
    panel,
  );
}

/** A part the person acts in, as its element. */
export function liveBlock(block: Block, did: Did, hooks: Hooks, part: string, render: Render) {
  switch (block.type) {
    case "checklist":
      return checklistOf(block, did, hooks, part);
    case "steps":
      return stepsOf(block, did, hooks, part);
    case "choices":
      return choicesOf(block, did, hooks, part);
    case "actions":
      return actionsOf(block, hooks);
    case "tabs":
      return tabsOf(block, did, hooks, part, render);
    default:
      return h("div", { class: "desk-answer-text" }, "");
  }
}
