import { describe, expect, it } from "vitest";
import { checkId, defaultId, defaultName } from "./names";

describe("defaultId", () => {
  // The same rule as desk-core `fallback_id`, so a scaffolded folder keeps the id endue would give it.
  it.each([
    ["my-app", "local.my-app"],
    ["My App", "local.my-app"],
    ["hello_ui", "local.hello-ui"],
    ["--notes--", "local.notes"],
    ["2fa", "local.p2fa"],
    ["---", "local.app"],
    ["", "local.app"],
    ["메모 앱", "local.app"],
    ["ab😀cd", "local.ab-cd"],
  ])("%j becomes %s", (folder, id) => {
    expect(defaultId(folder)).toBe(id);
    expect(checkId(id)).toBeNull();
  });
});

describe("defaultName", () => {
  it.each([
    ["my-app", "My app"],
    ["hello_ui", "Hello ui"],
    ["notes", "Notes"],
    ["---", "App"],
  ])("%j becomes %s", (folder, name) => {
    expect(defaultName(folder)).toBe(name);
  });
});

describe("checkId", () => {
  it.each(["example.my-app", "endue.eris", "a.b.c"])("accepts %s", (id) => {
    expect(checkId(id)).toBeNull();
  });

  it.each([
    "my-app",
    "Example.app",
    "example.2fa",
    "example..app",
    "example.my_app",
    `example.${"a".repeat(128)}`,
  ])("refuses %s", (id) => {
    expect(checkId(id)).toMatch(/^id /);
  });
});
