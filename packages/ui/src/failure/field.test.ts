// @vitest-environment jsdom
import { beforeEach, expect, it } from "vitest";
import { showFieldError } from "./field";

const byId = (id: string) => document.getElementById(id) as HTMLElement;

beforeEach(() => {
  document.body.innerHTML = `
    <input id="name" aria-describedby="hint" /><p id="hint">Up to 40 letters.</p>
    <p class="desk-field-error" id="name-error"></p>
    <input id="port" /><p class="desk-field-error" id="port-error" hidden></p>`;
});

it("says what is wrong under the field, which names the line and keeps its hint", () => {
  showFieldError(byId("name"), byId("name-error"), "There is a project with this name.");
  expect(byId("name-error").textContent).toBe("There is a project with this name.");
  expect(byId("name-error").querySelector("svg")).not.toBeNull();
  expect(byId("name").getAttribute("aria-invalid")).toBe("true");
  expect(byId("name").getAttribute("aria-describedby")).toBe("hint name-error");
  showFieldError(byId("port"), byId("port-error"), "Write a number up to 65535.");
  expect(byId("port-error").hidden).toBe(false);
  expect(byId("port").getAttribute("aria-describedby")).toBe("port-error");
});

it("goes when the person writes in the field again, or when there is nothing to say", () => {
  const [field, line] = [byId("name"), byId("name-error")];
  showFieldError(field, line, "Write a name.");
  // Said twice, it is there once.
  showFieldError(field, line, "Write a shorter name.");
  expect(line.textContent).toBe("Write a shorter name.");
  expect(field.getAttribute("aria-describedby")).toBe("hint name-error");
  field.dispatchEvent(new Event("input"));
  expect(line.childNodes).toHaveLength(0);
  expect(field.hasAttribute("aria-invalid")).toBe(false);
  expect(field.getAttribute("aria-describedby")).toBe("hint");
  showFieldError(byId("port"), byId("port-error"), "Write a number.");
  showFieldError(byId("port"), byId("port-error"), null);
  expect(byId("port-error").textContent).toBe("");
  expect(byId("port").hasAttribute("aria-describedby")).toBe(false);
});
