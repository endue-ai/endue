// The app on the SDK's test host: a desk in memory that answers the bridge, no app or browser.
// `desk app test examples/app-hello-ui` runs it with vitest, in a jsdom page.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineUiApp } from "@endue-ai/app-sdk";
import { createTestHost } from "@endue-ai/app-sdk/testing";
import { expect, it } from "vitest";
import { app } from "../ui/app.js";

// The app's own files, by their path in the folder.
const read = (path) => readFileSync(join(import.meta.dirname, "..", path), "utf8");
const manifest = JSON.parse(read("app.json"));

it("counts into app state and shows its bridge round trip", async () => {
  document.documentElement.innerHTML = read("ui/index.html");
  // A reload: the desk hands the app the state it saved.
  const host = createTestHost({ appId: manifest.id, state: { count: 2 } });
  await defineUiApp(app, host.transport);
  await host.settle();

  const count = /** @type {Element} */ (document.querySelector("[data-testid=count]"));
  expect(count.textContent).toBe("2");
  /** @type {HTMLElement} */ (document.querySelector("desk-button")).click();
  expect(count.textContent).toBe("3");
  expect(host.state).toEqual({ count: 3 });
  expect(host.calls.map((call) => call.method)).toEqual(["perm.query"]);
  expect(/** @type {Element} */ (document.querySelector("[data-testid=bridge]")).textContent).toBe(
    "bridge: ok, 0 grants",
  );
});
