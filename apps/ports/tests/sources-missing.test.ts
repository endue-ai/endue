// @vitest-environment jsdom
// Acceptance tests of #1944: when the containers are left out because Docker Studio is not
// installed, and the build lists it as official, the notes name it and offer its install; the press
// installs it through the desk (desk.apps.install-official) and asks the sources again. A Docker
// Studio that is installed but refuses keeps the old sentence, and nothing installs on its own.
import { expect, it } from "vitest";
import { $, $$, json, mount, SOURCES, withMore } from "./harness";

const NEED = "desk.apps.need";
const INSTALL = "desk.apps.install-official";
const off = (code: string) => Object.assign(new Error("no"), { code });
const missing =
  (official: boolean, name = "Docker Studio") =>
  () => ({
    app: "endue.docker-studio",
    installed: false,
    official,
    name,
  });

it("says Docker Studio is not installed and installs it on the press only", async () => {
  const computer = withMore();
  computer.sources[SOURCES.containers] = off("unknown_command");
  computer.sources[NEED] = missing(true);
  let installed = 0;
  computer.sources[INSTALL] = () => {
    installed += 1;
    computer.sources[SOURCES.containers] = [
      { name: "shop-web-1", image: "example/web:1.0", ports: ["8080:80/tcp"] },
    ];
    return { id: "endue.docker-studio", installed: true, official: true };
  };
  const window = await mount({ computer });
  const note = $("#notes");
  expect(note.hidden).toBe(false);
  expect(note.textContent).toContain("Containers are left out: Docker Studio is not installed.");
  expect(note.textContent).not.toContain("what lists them is off or said no");
  const asked = window.asked.filter(({ id }) => id === NEED);
  expect(asked).toEqual([expect.objectContaining({ args: { app: "endue.docker-studio" } })]);
  const buttons = $$("#notes button");
  expect(buttons.map((one) => one.textContent)).toEqual(["Ask again", "Install Docker Studio"]);
  await window.pass(40_000, 500);
  expect(installed).toBe(0);

  $$("#notes button")[1]?.click();
  await window.settle();
  expect(installed).toBe(1);
  expect(window.asked.filter(({ id }) => id === INSTALL)).toEqual([
    expect.objectContaining({ args: { app: "endue.docker-studio" } }),
  ]);
  // Asked again at once: the containers are back and the note goes.
  expect(window.app.state.rows.find((row) => row.port === 8080)?.owner).toMatchObject({
    kind: "container",
  });
  expect(note.hidden).toBe(true);
  window.close();
});

it("keeps the old sentence when Docker Studio is installed but refuses, or is not official", async () => {
  const answers = [
    () => ({ app: "endue.docker-studio", installed: true, official: true, name: "Docker Studio" }),
    missing(false, "endue.docker-studio"),
  ];
  for (const answer of answers) {
    const computer = withMore();
    computer.sources[SOURCES.containers] = off("unknown_command");
    computer.sources[NEED] = answer;
    const window = await mount({ computer });
    expect($("#notes").textContent).toContain("what lists them is off or said no");
    expect($$("#notes button").map((one) => one.textContent)).toEqual(["Ask again"]);
    window.close();
  }
});

it("does not ask what Docker Studio is when the containers were refused", async () => {
  const computer = withMore();
  computer.sources[SOURCES.containers] = off("permission_denied");
  computer.sources[NEED] = missing(true);
  const window = await mount({ computer });
  expect(window.asked.filter(({ id }) => id === NEED)).toEqual([]);
  expect($$("#notes button")).toHaveLength(1);
  window.close();
});

it("says so in Korean", async () => {
  const computer = withMore();
  computer.sources[SOURCES.containers] = off("unknown_command");
  computer.sources[NEED] = missing(true, "Docker 스튜디오");
  const window = await mount({ computer, language: "ko" });
  expect($$("#notes button").at(-1)?.textContent).toBe("Docker 스튜디오 설치");
  expect($("#notes").textContent).toContain("Docker 스튜디오");
  window.close();
});

it("may ask the desk what a missing app is and install an official one, and nothing more", () => {
  const manifest = json("app.json");
  expect(manifest.permissions).toContainEqual({
    permission: "cmd:invoke",
    ids: ["desk.apps.need", "desk.apps.install-official"],
  });
});
