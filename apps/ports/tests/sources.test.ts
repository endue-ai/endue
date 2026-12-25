// @vitest-environment jsdom
import { expect, it } from "vitest";
import { $, listening, mount, SOURCES, withMore } from "./harness";

const owner = (window: Awaited<ReturnType<typeof mount>>, port: number) =>
  window.app.state.rows.find((row) => row.port === port)?.owner;
const times = (window: Awaited<ReturnType<typeof mount>>, id: string) =>
  window.asked.filter((one) => one.id === id).length;
const off = (code: string) => Object.assign(new Error("no"), { code });

it("joins runs, terminal sessions and containers through the three read-only commands", async () => {
  const window = await mount({
    computer: withMore(listening(605, [4100], { ppid: 602, command: "node api.js" })),
  });
  expect([...new Set(window.asked.map(({ id }) => id))].sort()).toEqual(
    Object.values(SOURCES).sort(),
  );
  expect(owner(window, 4100)).toMatchObject({ kind: "run", runId: "run-7", agent: "claude" });
  expect(owner(window, 8000)).toMatchObject({ kind: "terminal", session: "t-1", title: "zsh" });
  expect(owner(window, 8080)).toMatchObject({ kind: "container", container: "shop-web-1" });
  expect($("#notes").hidden).toBe(true);
  // With every sample, they are asked once more.
  await window.pass(2_000);
  for (const id of Object.values(SOURCES)) expect(times(window, id), id).toBe(2);
  window.close();
});

it("a source that is off or refused leaves its owner kind out and says so once", async () => {
  const computer = withMore();
  computer.sources[SOURCES.containers] = off("unknown_command");
  computer.sources[SOURCES.terminals] = off("permission_denied");
  const window = await mount({ computer });
  expect(owner(window, 8080)).toMatchObject({ kind: "app", name: "Engine" });
  expect(owner(window, 8000)?.kind).not.toBe("terminal");
  expect(window.app.state.rows).toHaveLength(7);

  const note = $("#notes");
  expect(note.hidden).toBe(false);
  expect(note.textContent?.match(/Containers/g)).toHaveLength(1);
  expect(note.textContent?.match(/Terminal tabs/g)).toHaveLength(1);
  expect(note.textContent).not.toContain("Agent runs");
  expect(note.querySelectorAll("button")).toHaveLength(1);
  await window.pass(20_000, 500);
  // Asked again after 30 seconds, not with each sample; logged once.
  expect(times(window, SOURCES.containers)).toBe(1);
  expect(times(window, SOURCES.runs)).toBe(11);
  const logged = window.logs.filter(({ message }) => message.includes(SOURCES.containers));
  expect(logged).toHaveLength(1);
  await window.pass(11_000, 500);
  expect(times(window, SOURCES.containers)).toBe(2);
  await window.pass(4_000);
  expect(times(window, SOURCES.containers)).toBe(2);
  expect(window.logs.filter(({ message }) => message.includes(SOURCES.containers))).toHaveLength(1);

  // Ask again asks at once, and the note goes when they answer.
  computer.sources[SOURCES.containers] = [
    { name: "shop-web-1", image: "example/web:1.0", ports: ["8080:80/tcp"] },
  ];
  computer.sources[SOURCES.terminals] = [];
  $("#notes button").click();
  await window.settle();
  expect(times(window, SOURCES.containers)).toBe(3);
  expect(owner(window, 8080)).toMatchObject({ kind: "container", container: "shop-web-1" });
  expect(note.hidden).toBe(true);
  window.close();

  // One that never answers holds the window up for a moment only, and is not asked twice at once.
  const slow = withMore();
  slow.sources[SOURCES.containers] = new Promise(() => {});
  const waits = await mount({ computer: slow });
  await waits.pass(5_000);
  expect(waits.app.state.rows).toHaveLength(7);
  expect($("#notes").textContent).toContain("Containers");
  await waits.pass(40_000, 500);
  expect(times(waits, SOURCES.containers)).toBe(1);
  waits.close();
});
