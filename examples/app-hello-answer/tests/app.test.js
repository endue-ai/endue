// The app on the SDK's test host, in a jsdom page. `desk app test examples/app-hello-answer` runs it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineUiApp } from "@endue-ai/app-sdk";
import { createTestHost } from "@endue-ai/app-sdk/testing";
import { expect, it } from "vitest";
import { app, savedBy } from "../ui/app.js";

const read = (path) => readFileSync(join(import.meta.dirname, "..", path), "utf8");
const manifest = JSON.parse(read("app.json"));
/** @param {string} id @returns {any} */
const at = (id) => document.getElementById(id);
const text = (id) => at(id).textContent;

async function open(state) {
  document.documentElement.innerHTML = read("ui/index.html");
  const host = createTestHost({ appId: manifest.id, ...(state ? { state } : {}) });
  await defineUiApp(app, host.transport);
  await host.settle();
  return host;
}

it("says the plan in a sentence, its numbers and a chart that lights the last year", async () => {
  await open();
  expect(text("lead")).toBe("Save 500 a month and you have 18,950 in 3 years.");
  expect([text("paid"), text("interest")]).toEqual(["18,000", "950"]);
  expect(at("chart").data.entries.map((entry) => entry.value)).toEqual(savedBy(500, 3));
  expect(at("chart").getAttribute("highlight")).toBe("2");
  // The slider's fill stands where its value does.
  expect(at("monthly").style.getPropertyValue("--at")).toBe("0.2105");
});

it("follows the slider and the stepper at once, and keeps what the person set", async () => {
  const host = await open();
  at("monthly").value = "1000";
  at("monthly").dispatchEvent(new Event("input"));
  expect(text("lead")).toBe("Save 1,000 a month and you have 37,900 in 3 years.");
  at("fewer").click();
  at("fewer").click();
  expect(text("lead")).toBe("Save 1,000 a month and you have 12,194 in a year.");
  expect(at("fewer").disabled).toBe(true);
  expect(at("chart").getAttribute("highlight")).toBe("0");
  const [first] = document.querySelectorAll(".desk-check");
  /** @type {HTMLElement} */ (first).click();
  expect(host.state).toEqual({ monthly: 1000, years: 1, done: [true, false] });
});

it("comes back as the person left it, at the most years too", async () => {
  await open({ monthly: 2000, years: 10, done: [false, true] });
  expect(at("monthly").value).toBe("2000");
  expect(at("monthly").style.getPropertyValue("--at")).toBe("1.0000");
  expect([text("years"), at("more").disabled]).toEqual(["10", true]);
  expect(at("chart").data.entries).toHaveLength(10);
  const ticks = /** @type {NodeListOf<HTMLInputElement>} */ (
    document.querySelectorAll(".desk-check")
  );
  expect([...ticks].map((tick) => tick.checked)).toEqual([false, true]);
});
