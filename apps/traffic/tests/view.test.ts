// @vitest-environment jsdom
import { expect, it } from "vitest";
import { LIMITS } from "../ui/model.js";
import { linux, macos } from "./fixtures";
import { $, $$, computer, createDisk, mount, SOURCES } from "./harness";

const text = (selector: string) => ($(selector).hidden ? "" : ($(selector).textContent ?? ""));
const titles = (list: string) => $$(`${list} .desk-list-title`).map((el) => el.textContent);
const listed = () => titles("#places").sort();
const PLACES = ["192.0.2.10", "198.51.100.7", "2001:db8::53", "203.0.113.9"];
const refusal = () => Object.assign(new Error("no"), { code: "permission_denied" });

it("a partly refused sample says so and keeps its rows", async () => {
  const window = await mount();
  expect($("#notes").hidden).toBe(true);
  expect(listed()).toEqual([...PLACES].sort());

  window.computer.complaints = "not permitted\nnot permitted\n";
  await window.pass(2_000);
  expect(text("#notes > p")).toMatch(/held back part of its list: 2 lines/);
  expect($("#notes").hidden).toBe(false);
  expect(listed()).toEqual([...PLACES].sort());

  window.computer.complaints = "";
  await window.pass(2_000);
  expect($("#notes").hidden).toBe(true);
  window.close();
});

it("says what it cannot see and that it blocks nothing", async () => {
  expect(LIMITS).toEqual({ shortLived: true, contents: false, otherUsers: false });
  const window = await mount();
  expect(text("#about")).toMatch(/only looks\. It blocks nothing/);
  expect(text("#about")).toMatch(/opens and closes between two looks is missed/);
  expect(text("#about")).toMatch(/over a connection is not read/);
  expect(text("#about")).toMatch(/Other users' processes are not all here/);
  window.close();

  const korean = await mount({ language: "ko" });
  expect(text("#about")).toMatch(/보기만 합니다/);
  expect($$("#about p")).toHaveLength(4);
  korean.close();

  // When it was not looking is said too.
  const away = await mount();
  expect($("#journal").hidden).toBe(true);
  away.hide();
  await away.pass(300_000, 1_000);
  away.show();
  await away.settle();
  expect(text("#journal")).toMatch(/was not looking from .+ to .+\./);
  away.close();
});

it("shows this computer and your network as two fixed rows above the destinations", async () => {
  const window = await mount();
  expect(titles("#zones")).toEqual(["This computer", "Your network"]);
  const counts = () => $$("#zones .desk-list-meta").map((el) => el.textContent);
  expect(counts()).toEqual(["1 connection", "2 connections"]);
  const after = Node.DOCUMENT_POSITION_FOLLOWING;
  expect($("#zones").compareDocumentPosition($("#places")) & after).toBeTruthy();
  expect(listed()).toEqual([...PLACES].sort());
  expect(text("#places")).toContain("Agent run: claude");
  expect(text("#places")).toContain("Ports 443, 8443");

  // They stay, and each is the same row, whatever there is.
  const rows = $$("#zones li");
  window.computer.connections = `${macos.looks[0]?.split("\n")[0]}\n`;
  await window.pass(2_000);
  expect($$("#zones li")).toEqual(rows);
  expect(counts()).toEqual(["0 connections", "0 connections"]);
  expect(listed()).toEqual([...PLACES].sort());
  window.close();
});

it("every state is a sentence with a way forward", async () => {
  const nothing = await mount({ computer: computer(linux, { connections: "" }) });
  expect(titles("#zones")).toHaveLength(2);
  expect(text("#nothing")).toContain("Nothing outside is connected");
  expect(text("#nothing")).toContain("start an agent");
  nothing.computer.connections = linux.looks[0] ?? "";
  await nothing.pass(2_000);
  expect($("#nothing").hidden).toBe(true);
  nothing.close();

  // The person said no: it looks no more until they ask again, which asks them once.
  const fails = { nettop: "permission_denied", ps: "permission_denied" };
  const refused = await mount({ computer: computer(macos, { fails }), grants: false });
  expect($("#problem .desk-error-title").textContent).toBe("Traffic cannot look yet");
  expect(text("#problem")).toContain("not allowed");
  // It waits on the person: that is no failure.
  expect($("#problem").dataset.tone).toBe("attention");
  expect($("#state").hidden).toBe(true);
  expect($("#lists").hidden).toBe(true);
  expect(text("#about")).not.toBe("");
  const tried = refused.spawned.length;
  await refused.pass(60_000, 1_000);
  expect(refused.spawned).toHaveLength(tried);
  expect(refused.requests).toEqual([]);
  const ask = $(".desk-error-actions button");
  expect(ask.textContent).toBe("Ask again");
  ask.click();
  await refused.settle();
  // It says the same, so the button stays where the keys are.
  expect($(".desk-error-actions button")).toBe(ask);
  expect(refused.requests).toHaveLength(1);
  expect(refused.requests[0]).toMatchObject({
    permission: { permission: "proc:spawn", commands: ["/usr/bin/nettop", "/bin/ps"] },
    again: true,
  });
  expect(text("#problem")).toContain("not allowed");
  refused.grant(true);
  ask.click();
  await refused.settle();
  expect($("#problem").hidden).toBe(true);
  expect(listed()).toEqual([...PLACES].sort());
  refused.close();

  const elsewhere = await mount({ computer: computer(macos, { platform: "windows" }) });
  expect(text("#problem")).toMatch(/macOS and Linux\. Open endue on/);
  expect($("#problem").querySelector(".desk-error-actions")).toBeNull();
  expect($("#clear").hidden).toBe(true);
  elsewhere.close();

  // Linux has ss in one of two places; with neither, it says which.
  const here = { "/usr/bin/ss": "not_found" };
  const second = await mount({ computer: computer(linux, { fails: here }) });
  expect($("#problem").hidden).toBe(true);
  second.close();
  const missing = await mount({ computer: computer(linux, { fails: { ss: "not_found" } }) });
  expect(text("#problem")).toContain("/usr/sbin/ss");
  missing.computer.fails = {};
  $(".desk-error-actions button").click();
  await missing.settle();
  expect($("#problem").hidden).toBe(true);
  missing.close();

  // A source that is off leaves its owners out, says so once and is asked again on a press.
  const off = { [SOURCES.runs]: refusal() };
  const left = await mount({ computer: computer(macos, { sources: off }) });
  expect(text("#notes > p")).toBe("Agent runs are left out: what lists them is off or said no.");
  expect(listed()).toEqual([...PLACES].sort());
  left.computer.sources[SOURCES.runs] = { runs: macos.runs };
  $("#notes > button").click();
  await left.settle();
  expect(left.requests[0]).toMatchObject({
    permission: { permission: "cmd:invoke", ids: [SOURCES.runs] },
  });
  expect($("#notes").hidden).toBe(true);
  left.close();

  // Clearing asks first, and says where the journal went.
  const cleared = await mount();
  $("#clear").click();
  expect($("#sure").hidden).toBe(false);
  expect(document.activeElement).toBe($("#keep"));
  $("#keep").click();
  expect($("#sure").hidden).toBe(true);
  expect(listed()).toHaveLength(4);
  $("#clear").click();
  $("#empty").click();
  await cleared.settle();
  expect(listed()).toEqual([]);
  expect(text("#journal")).toContain("in the Trash");
  cleared.close();
});

it("a look that fails keeps the last one, and says why under it", async () => {
  const window = await mount();
  expect($("#notes").hidden).toBe(true);
  window.computer.fails = { nettop: "io_error" };
  await window.pass(2_000);
  expect($("#problem").hidden).toBe(true);
  expect(listed()).toEqual([...PLACES].sort());
  expect($("#notes-failed").classList).toContain("is-compact");
  expect(text("#notes-failed .desk-error-title")).toBe(
    "The last look failed. The system's programs did not list the connections. Look again in a moment.",
  );
  window.computer.fails = {};
  $("#notes-failed .desk-error-actions button").click();
  await window.settle();
  expect($("#notes").hidden).toBe(true);
  window.close();

  // With nothing to keep, it stands for the lists.
  const first = await mount({ computer: computer(macos, { fails: { nettop: "io_error" } }) });
  expect(text("#problem .desk-error-title")).toBe("The last look failed");
  expect($("#notes").hidden).toBe(true);
  expect($("#lists").hidden).toBe(true);
  first.close();
});

it("a journal that could not be cleared says why, and the words go when they are read", async () => {
  const disk = createDisk();
  disk.fails["fs.trash"] = "io_error";
  const window = await mount({ disk });
  $("#clear").click();
  $("#empty").click();
  await window.settle();
  expect(text("#journal .desk-error-title")).toMatch(
    /^The journal could not be moved to the Trash\./,
  );
  await expect(window.app.run("endue.traffic.clear")).rejects.toThrow(
    /^The journal could not be moved to the Trash\. /,
  );
  $("#journal .desk-error-close").click();
  expect($("#journal").hidden).toBe(true);
  window.close();
});
