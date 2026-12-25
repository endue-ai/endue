// @vitest-environment jsdom
import { expect, it } from "vitest";
import { $$, listed, listening, mount, SOURCES, view, withMore } from "./harness";

const SECRETS = ["tok-a1b2c3", "pw-d4e5f6", "cred-g7h8i9", "s3cr3t-cache", "tab-j0k1l2"];
const COMMAND =
  "node api.js --token tok-a1b2c3 DB_PASSWORD=pw-d4e5f6 https://me:cred-g7h8i9@example.com";

it("a secret in a command line reaches neither the window, an agent's answer nor the log", async () => {
  const computer = withMore(listening(605, [4100], { ppid: 602, command: COMMAND }));
  // A tab's title may be the command that runs in it.
  computer.sources[SOURCES.terminals] = [
    { session: "t-1", title: "serve --token tab-j0k1l2", pid: 620 },
  ];
  const window = await mount({ computer });
  expect(computer.processes).toContain("tok-a1b2c3");

  const seen = [document.documentElement.outerHTML];
  const canvas = document.querySelector("canvas");
  canvas?.focus();
  view("list");
  expect(listed()).toHaveLength(8);
  for (const row of $$("#rows [data-id]")) {
    row.click();
    seen.push(document.documentElement.outerHTML);
  }
  const text = document.querySelector<HTMLInputElement>("#text");
  if (text) text.value = "tok";
  text?.dispatchEvent(new Event("input", { bubbles: true }));
  seen.push(document.documentElement.outerHTML);
  seen.push(JSON.stringify(window.paint.calls));
  seen.push(JSON.stringify(await window.invoke("endue.ports.list")));
  seen.push(JSON.stringify(await window.invoke("endue.ports.who", { port: 4100 })));
  Object.assign(computer, withMore());
  await window.pass(2_000);
  expect(window.logs.length).toBeGreaterThan(0);
  seen.push(JSON.stringify(window.logs));

  for (const secret of SECRETS) for (const one of seen) expect(one).not.toContain(secret);
  expect(seen.join()).toContain("--token •••");
  window.close();
});
