// @vitest-environment jsdom
// The reporter's card (#864): offered only where the plan says it applies, its change to the
// program's settings shown line by line, written only when the person says yes, with the text they
// reviewed, and taken out again from the same card.
import { afterEach, expect, it, vi } from "vitest";
import { CLAUDE, PLAN } from "./fixtures";
import { $, $$, mount, pass } from "./harness";

afterEach(() => vi.useRealTimers());

const press = async (selector: string) => {
  $(selector).click();
  await pass();
};

it("the reporter is offered where it applies, written only on a yes and removed from the same card", async () => {
  let installed = false;
  const usage = await mount({
    desk: {
      "desk.agents.reporter": (args) =>
        args.agent === "claude" ? { ...PLAN, installed } : { supported: false, installed: false },
      "desk.agents.reporter-install": () => {
        installed = true;
        return { installed: true, path: PLAN.path };
      },
      "desk.agents.reporter-remove": () => {
        installed = false;
        return { installed: false };
      },
    },
  });
  const writes = () =>
    usage.calls
      .filter((call) => /^desk\.agents\.reporter-/.test(call.id))
      .map((call) => [call.id, call.args]);
  const card = `.reporter[data-account="${CLAUDE}"]`;

  // Only Claude Code's account is offered one: Codex states its limits in its own session files.
  expect($$(".reporter").map((one) => one.dataset.account)).toEqual([CLAUDE]);
  expect($(card).textContent).toContain("Review the change");
  expect($$(`${card} .change`)).toEqual([]);

  // Review draws the lines that change, and Cancel closes it with nothing written.
  await press(`${card} [data-act="review"]`);
  expect($(`${card} figcaption`).textContent).toBe(`${PLAN.path}, from line 5`);
  expect($$(`${card} del`).map((line) => line.textContent)).toEqual([
    '-     "command": "~/.claude/statusline.sh"',
  ]);
  const [added] = $$(`${card} ins`).map((line) => line.textContent);
  expect(added).toMatch(/^\+ {5}"command": "sh '.+claude-status\.sh' /);
  await press(`${card} [data-act="cancel"]`);
  expect($$(`${card} .change`)).toEqual([]);
  expect(writes()).toEqual([]);

  // Yes writes it, with the text the person reviewed; the card then offers to take it out.
  await press(`${card} [data-act="review"]`);
  await press(`${card} [data-act="install"]`);
  expect(writes()).toEqual([
    ["desk.agents.reporter-install", { agent: "claude", account: CLAUDE, before: PLAN.before }],
  ]);
  expect($(card).textContent).toContain("Remove the reporter…");

  // Remove on the same card takes it out.
  await press(`${card} [data-act="review"]`);
  await press(`${card} [data-act="remove"]`);
  expect(writes()).toEqual([
    ["desk.agents.reporter-install", { agent: "claude", account: CLAUDE, before: PLAN.before }],
    ["desk.agents.reporter-remove", { agent: "claude", account: CLAUDE }],
  ]);
  expect($(card).textContent).toContain("Review the change");

  // A write that fails leaves the card open and says why.
  const failing = await mount({
    desk: {
      "desk.agents.reporter-install": () => {
        throw new Error("read-only");
      },
    },
  });
  await press(`${card} [data-act="review"]`);
  await press(`${card} [data-act="install"]`);
  expect($(`${card} [role="alert"]`).textContent).toBe(
    "The settings file could not be changed. Check that it can be written, then try again.",
  );
  expect(failing.calls.filter((call) => call.id === "desk.agents.reporter-install")).toHaveLength(
    1,
  );
});
