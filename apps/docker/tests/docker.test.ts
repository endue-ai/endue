import { describe, expect, it } from "vitest";
import { notReachable } from "../ui/errors.js";
import { FIRST_ASK_MS } from "../ui/reach.js";
import { EVENT_ARGS } from "../ui/watch.js";
import {
  DAEMON_DOWN,
  DB_ID,
  event,
  INSPECT,
  PS,
  STATS,
  VERSION,
  VERSION_DOWN,
  WEB_ID,
} from "./fixtures";
import { engine, mount } from "./harness";

/** What the header says of DAEMON_DOWN: not reachable, where docker looked. */
const DOWN = notReachable("unix:///Users/me/.docker/run/docker.sock");

const wait = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("the engine", () => {
  it("says which engine and context it talks to, follows its events and lists the containers", async () => {
    const m = await mount();
    expect(m.view.headers.at(-1)).toEqual({
      context: "desktop-linux",
      engine: "Docker 29.8.1 · Docker Desktop 4.93.0 (240920)",
      problem: "",
      live: true,
    });
    expect(m.docker.last("events")?.args).toEqual([...EVENT_ARGS]);
    // It opens on the overview (ADR 0114); the containers are one key away.
    expect(m.view.shown.at(-1)).toBe("overview");
    expect(m.view.latest("overview").running.map((c) => c.name)).toEqual([
      "shop-web-1",
      "shop-db-1",
    ]);
    await m.keys.containers?.();
    expect(m.view.latest("containers").containers.map((c: { name: string }) => c.name)).toEqual([
      "shop-web-1",
      "shop-db-1",
      "scratch",
    ]);
    expect(m.docker.last("ps")?.args.slice(0, 3)).toEqual(["ps", "-a", "--no-trunc"]);
  });

  it("mounts handlers without registering commands already declared in the manifest", async () => {
    const m = await mount();
    expect(m.params("cmd.register")).toEqual([]);
  });

  it("says Docker is not running on the overview, and recovers on refresh", async () => {
    let up = false;
    const m = await mount({
      script: engine({
        version: () =>
          up ? { stdout: VERSION } : { stdout: VERSION_DOWN, stderr: DAEMON_DOWN, code: 1 },
        ps: () => (up ? { stdout: PS } : { stderr: DAEMON_DOWN, code: 1 }),
        events: () => (up ? { hang: true } : { stderr: DAEMON_DOWN, code: 1 }),
      }),
    });
    expect(m.view.headers.at(-1)?.problem).toBe(DOWN);
    // Nothing is read while the engine is down: the overview says so, with what to do.
    expect(m.view.lists.map((l) => l.name)).toEqual(["overview"]);
    expect(m.view.latest("overview").engine).toMatchObject({ up: false, problem: DOWN });
    expect(m.docker.of("ps")).toEqual([]);
    up = true;
    await m.keys.refresh?.();
    expect(m.view.headers.at(-1)?.problem).toBe("");
    expect(m.view.latest("overview").counts.total).toBe(3);
    expect(m.view.latest("overview").engine.up).toBe(true);
  });
});

describe("the engine coming back", () => {
  it("reads the screen again by itself once the engine answers again", async () => {
    let up = false;
    const m = await mount({
      script: engine({
        version: () =>
          up ? { stdout: VERSION } : { stdout: VERSION_DOWN, stderr: DAEMON_DOWN, code: 1 },
        ps: () => (up ? { stdout: PS } : { stderr: DAEMON_DOWN, code: 1 }),
        events: () => (up ? { hang: true } : { stderr: DAEMON_DOWN, code: 1 }),
      }),
    });
    expect(m.view.headers.at(-1)?.problem).toBe(DOWN);
    up = true;
    m.clock.advance(FIRST_ASK_MS);
    await m.settle();
    expect(m.view.headers.at(-1)).toMatchObject({ problem: "", live: true });
    expect(m.view.latest("overview").counts.total).toBe(3);
  });
});

describe("lists", () => {
  it("answers each list command with what it shows", async () => {
    const m = await mount();
    const containers = (await m.host.invoke("endue.docker.containers")) as Array<{
      id: string;
      stats: unknown;
    }>;
    expect(containers[0]).toMatchObject({ id: WEB_ID, stats: null });
    expect(
      ((await m.host.invoke("endue.docker.compose")) as Array<{ name: string }>).map((p) => p.name),
    ).toEqual(["shop", "old-demo"]);
    expect(m.view.latest("compose").containers.map((c: { service: string }) => c.service)).toEqual([
      "web",
      "db",
    ]);
    expect(((await m.host.invoke("endue.docker.images")) as unknown[]).length).toBe(3);
    expect(((await m.host.invoke("endue.docker.volumes")) as unknown[]).length).toBe(2);
    expect(((await m.host.invoke("endue.docker.networks")) as unknown[]).length).toBe(3);
    const system = (await m.host.invoke("endue.docker.system")) as {
      contexts: unknown[];
      disk: unknown[];
    };
    expect(system.contexts).toHaveLength(3);
    expect(system.disk).toHaveLength(4);
    expect(await m.host.invoke("endue.docker.open", { view: "volumes" })).toBe("volumes");
    expect(m.view.shown.at(-1)).toBe("volumes");
  });

  it("lists only running containers after a, and keeps the choice across a reload", async () => {
    const m = await mount();
    await m.keys.containers?.();
    await m.keys.toggleAll?.();
    expect(m.docker.last("ps")?.args.slice(0, 2)).toEqual(["ps", "--no-trunc"]);
    expect(m.host.state).toMatchObject({ all: false, view: "containers" });
    await m.host.invoke("endue.docker.containers", { all: true });
    expect(m.docker.last("ps")?.args[1]).toBe("-a");
  });

  it("streams resource use once while containers show, and again after another list", async () => {
    const m = await mount({
      init: { "endue.docker.stats-interval": 5 },
      script: engine({ "stats --no-stream": { stdout: STATS }, stats: { hang: true } }),
    });
    // The overview shows containers too: one stream, never a sample every few seconds.
    m.clock.advance(60_000);
    await m.settle();
    expect(m.docker.of("stats")).toEqual([["stats", "--no-trunc", "--format", "{{json .}}"]]);
    await m.keys.images?.();
    await m.settle();
    m.clock.advance(60_000);
    expect(m.docker.of("stats")).toHaveLength(1);
    await m.keys.compose?.();
    await m.settle();
    expect(m.docker.of("stats")).toHaveLength(2);
    // An agent's sample is still one `stats --no-stream`.
    const sample = (await m.host.invoke("endue.docker.stats")) as Array<{ id: string }>;
    expect(m.docker.last("stats", "--no-stream")).toBeDefined();
    expect(sample.map((s) => s.id)).toEqual([WEB_ID, DB_ID]);
  });
});

describe("events", () => {
  it("refreshes the list on screen once a burst of events is over, and tells about failures", async () => {
    const m = await mount();
    const stream = m.docker.last("events");
    const before = m.docker.of("ps").length;
    m.docker.write(
      stream?.procId ?? "",
      `${event("container", "die", WEB_ID, { exitCode: "2" })}\n`,
    );
    m.docker.write(stream?.procId ?? "", `${event("container", "start", WEB_ID)}\n`);
    await wait();
    m.clock.advance(250);
    await m.settle();
    expect(m.docker.of("ps").length).toBe(before + 1);
    expect(m.params("ui.notify")).toEqual([
      {
        level: "warning",
        title: "shop-web-1 stopped with exit code 2",
        body: "It ended on its own. Its logs say why.",
        scope: { permission: "ui:notify" },
      },
    ]);
  });

  it("does not tell about a container this app stopped", async () => {
    const m = await mount();
    await m.host.invoke("endue.docker.stop", { container: WEB_ID });
    m.docker.write(
      m.docker.last("events")?.procId ?? "",
      `${event("container", "die", WEB_ID, { exitCode: "137" })}\n`,
    );
    await wait();
    expect(m.params("ui.notify")).toEqual([]);
  });
});

describe("logs", () => {
  it("opens a container's logs as a buffer and follows them; closing the buffer stops them", async () => {
    const m = await mount({ script: engine({ logs: { hang: true } }) });
    expect(await m.host.invoke("endue.docker.logs", { container: "shop-web-1" })).toEqual({
      title: "docker logs: shop-web-1",
      follow: true,
    });
    expect(m.ran("desk.buffers.open")).toEqual([{ name: "docker logs: shop-web-1" }]);
    expect(m.view.shown.at(-1)).toBe("logs");
    const stream = m.docker.last("logs");
    expect(stream?.args).toEqual([
      "logs",
      "--timestamps",
      "--tail",
      "500",
      "--follow",
      "--",
      "shop-web-1",
    ]);
    m.docker.write(
      stream?.procId ?? "",
      "2026-10-31T06:00:00Z hello\n2026-10-31T06:00:01Z world\n",
    );
    await m.settle();
    expect(m.view.logViews.at(-1)?.lines.map((l) => l.text)).toEqual(["hello", "world"]);
    await m.host.command("desk.buffers.closed", { buffer: "endue.docker:1" });
    await m.settle();
    expect(m.docker.killed.map((k) => k.procId)).toContain(stream?.procId);
    expect(m.view.shown.at(-1)).toBe("overview");
  });

  it("stops and starts following, filters and shows times from the keys", async () => {
    const m = await mount({
      script: engine({ logs: { hang: true } }),
      commands: { "desk.palette.pick": () => "error" },
    });
    m.view.selected = { kind: "project", name: "shop", files: [] };
    await m.keys.logs?.();
    expect(m.docker.last("compose")?.cwd).toBe("/");
    await m.keys.toggleFollow?.();
    expect(m.view.logViews.at(-1)).toMatchObject({ follow: false, running: false });
    await m.keys.filter?.();
    expect(m.view.logViews.at(-1)?.filter).toBe("error");
    m.keys.toggleTimestamps?.();
    expect(m.view.logViews.at(-1)?.timestamps).toBe(true);
    await m.keys.toggleFollow?.();
    expect(m.view.logViews.at(-1)).toMatchObject({ follow: true, running: true });
  });

  it("reads the last lines for agents without a view", async () => {
    const m = await mount({
      script: engine({
        logs: { stdout: "2026-10-31T06:00:00Z one\n", stderr: "2026-10-31T06:00:01Z two\n" },
      }),
    });
    const { lines } = (await m.host.invoke("endue.docker.tail", {
      container: "web",
      tail: 5,
      since: "10m",
    })) as {
      lines: Array<{ stream: string; text: string }>;
    };
    expect(lines.map((l) => `${l.stream}:${l.text}`)).toEqual(["stdout:one", "stderr:two"]);
    expect(m.docker.last("logs")?.args).toEqual([
      "logs",
      "--timestamps",
      "--tail",
      "5",
      "--since",
      "10m",
      "--",
      "web",
    ]);
    expect(m.view.shown.at(-1)).toBe("overview");
  });
});

describe("detail, shell and files", () => {
  it("shows a container's detail as a buffer and reloads it when the container changes", async () => {
    const m = await mount();
    m.view.selected = {
      kind: "container",
      id: DB_ID,
      name: "shop-db-1",
      state: "running",
      project: "shop",
    };
    const model = (await m.host.invoke("endue.docker.inspect")) as { name: string };
    expect(model.name).toBe("shop-db-1");
    expect(m.ran("desk.buffers.open")).toEqual([{ name: "docker inspect: shop-db-1" }]);
    expect(m.docker.last("container", "inspect")?.args).toEqual([
      "container",
      "inspect",
      "--",
      DB_ID,
    ]);
    const reads = m.docker.of("container").length;
    m.docker.write(
      m.docker.last("events")?.procId ?? "",
      `${event("container", "health_status: healthy", DB_ID)}\n`,
    );
    await wait();
    m.clock.advance(250);
    await m.settle();
    expect(m.docker.of("container").length).toBe(reads + 1);
  });

  it("removes the container on screen and goes back to the list once it is gone", async () => {
    let removed = false;
    const m = await mount({
      commands: { "desk.palette.pick": () => "yes" },
      script: engine({
        rm: () => {
          removed = true;
          return {};
        },
        "container inspect": () =>
          removed
            ? { code: 1, stderr: `Error response from daemon: No such container: ${DB_ID}\n` }
            : { stdout: INSPECT },
      }),
    });
    await m.host.invoke("endue.docker.inspect", { container: DB_ID });
    expect(await m.host.invoke("endue.docker.remove")).toBe("Removed shop-db-1.");
    expect(m.view.shown.at(-1)).toBe("overview");
    expect(m.view.details.at(-1)).toBeNull();
    await m.host.command("desk.buffers.show", { buffer: "endue.docker:1" });
    await m.settle();
    expect(m.view.shown.at(-1)).toBe("overview");
  });

  it("opens a shell inside the container in a terminal, with the context in use", async () => {
    const m = await mount({ store: { context: "build" } });
    m.view.selected = {
      kind: "container",
      id: WEB_ID,
      name: "shop-web-1",
      state: "running",
      project: "shop",
    };
    await m.keys.shell?.();
    expect(m.ran("endue.terminal.run")).toEqual([
      {
        command: "docker",
        args: ["--context", "build", "exec", "-it", "--", WEB_ID, "/bin/sh"],
        title: "shop-web-1: /bin/sh",
        dockerShell: true,
      },
    ]);
    await m.host.invoke("endue.docker.shell", {
      container: "shop-db-1",
      command: ["psql", "-U", "postgres"],
    });
    expect((m.ran("endue.terminal.run").at(-1) as { args: string[] }).args.slice(-4)).toEqual([
      "shop-db-1",
      "psql",
      "-U",
      "postgres",
    ]);
    await expect(
      m.host.invoke("endue.docker.shell", { container: "x", command: "bash" }),
    ).rejects.toThrow(/list of text/);
  });

  it("says to turn on the terminal when it is off", async () => {
    const m = await mount({ commands: { "endue.terminal.run": undefined } });
    await expect(m.host.invoke("endue.docker.shell", { container: "web" })).rejects.toThrow(
      /Terminal app/,
    );
  });

  it("opens a project's Compose file on the desk, reading the projects when needed", async () => {
    const m = await mount();
    expect(await m.host.invoke("endue.docker.open-file", { project: "shop" })).toBe(
      "/Users/me/shop/compose.yaml",
    );
    expect(m.ran("desk.files.open")).toEqual([{ path: "/Users/me/shop/compose.yaml" }]);
  });
});
