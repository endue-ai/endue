// @vitest-environment jsdom
// A menu's row may have more than one class, as a method's and an environment's do.
import { expect, it, vi } from "vitest";
import { showMenu } from "../ui/menu.js";

it("a menu whose rows have two classes opens, and a row runs", () => {
  const run = vi.fn();
  const button = document.body.appendChild(document.createElement("button"));
  showMenu([{ label: "GET", className: "m-get as-menu-method", checked: true, run }], button);
  const row = document.querySelector<HTMLElement>('[role="menu"] .m-get.as-menu-method');
  expect(row?.textContent).toBe("GET");
  row?.click();
  expect(run).toHaveBeenCalledOnce();
  expect(document.querySelector('[role="menu"]')).toBeNull();
});
