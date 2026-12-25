// AI: what a suggested command may do before it runs, and what a prompt never carries.
import { describe, expect, it } from "vitest";
import { checkSuggested } from "../ui/ai-commands.js";
import {
  containerFacts,
  diagnosePrompt,
  engineFacts,
  logsPrompt,
  TOOLS,
} from "../ui/ai-prompts.js";
import { stacksOf } from "../ui/model.js";
import * as parse from "../ui/parse.js";
import { ownPath } from "../ui/run.js";
import { useMessages } from "../ui/words.js";
import { say, useEnglish, words } from "./words";

useEnglish();

describe("suggested commands", () => {
  it("runs docker's own reads and changes, asking first", () => {
    expect(checkSuggested(["stop", "ollama"])).toMatchObject({
      ok: true,
      changes: true,
      destructive: false,
      line: "docker stop ollama",
    });
    expect(checkSuggested(["docker", "stats", "--no-stream"])).toMatchObject({
      ok: true,
      changes: false,
    });
    expect(checkSuggested(["compose", "--project-name", "shop", "start", "migrate"])).toMatchObject(
      { ok: true, changes: true },
    );
    expect(checkSuggested(["image", "prune", "--all", "--force"])).toMatchObject({
      ok: true,
      destructive: true,
    });
    expect(checkSuggested(["rm", "-f", "web"])).toMatchObject({ ok: true, destructive: true });
  });

  it("refuses what reaches into this computer or is not docker's", () => {
    expect(checkSuggested(["run", "--privileged", "alpine"]).ok).toBe(false);
    expect(checkSuggested(["run", "--network", "host", "alpine"]).ok).toBe(false);
    expect(checkSuggested(["run", "-v", "/:/host", "alpine"]).ok).toBe(false);
    expect(
      checkSuggested(["run", "-v", "/var/run/docker.sock:/var/run/docker.sock", "alpine"]).ok,
    ).toBe(false);
    expect(checkSuggested(["context", "rm", "prod"]).ok).toBe(false);
    expect(checkSuggested(["swarm", "leave"]).ok).toBe(false);
    expect(checkSuggested("rm -rf /").ok).toBe(false);
    expect(checkSuggested([]).ok).toBe(false);
  });

  it("runs only the flags it knows, and folders of the person's own written in full", () => {
    const ok = (...args: string[]) => checkSuggested(args).ok;
    expect(
      ok(
        "run",
        "-d",
        "--name",
        "web",
        "-p",
        "8080:80",
        "-v",
        "~/site:/usr/share/nginx/html",
        "nginx",
      ),
    ).toBe(true);
    expect(
      ok("run", "-v", "data:/var/lib/db", "--mount", "type=volume,src=x,dst=/x", "postgres"),
    ).toBe(true);
    expect(ok("run", "--rm", "alpine", "ls", "-la", "--privileged")).toBe(true);
    expect(ok("logs", "--tail=50", "-f", "web")).toBe(true);
    expect(ok("ps", "--format", "{{json .}}")).toBe(true);
    expect(ok("build", "-t", "app", "/Users/me/app")).toBe(true);
    expect(ok("cp", "web:/var/log/app.log", "/Users/me/Downloads/app.log")).toBe(true);
    expect(ok("compose", "-f", "/Users/me/shop/compose.yaml", "up", "-d")).toBe(true);
    expect(ok("container", "stop", "-t", "5", "web")).toBe(true);

    expect(ok("run", "--mount", "type=bind,source=/etc,target=/x", "alpine")).toBe(false);
    expect(ok("run", "-v", "~/.ssh:/keys", "alpine")).toBe(false);
    expect(ok("run", "-v", "/Users/me/Library/Keychains:/k", "alpine")).toBe(false);
    expect(ok("run", "-v", "/Users/me/../../etc:/e", "alpine")).toBe(false);
    expect(ok("run", "--volume=/etc:/e", "alpine")).toBe(false);
    expect(ok("run", "--cap-add", "SYS_ADMIN", "alpine")).toBe(false);
    expect(ok("run", "--env-file", "/Users/me/secrets", "alpine")).toBe(false);
    expect(ok("exec", "--privileged", "web", "sh")).toBe(false);
    expect(ok("volume", "create", "--opt", "device=/", "x")).toBe(false);
    expect(ok("cp", "web:/x", "/etc/x")).toBe(false);
    expect(ok("build", ".")).toBe(false);
    expect(ok("build", "--secret", "id=k,src=/Users/me/k", "/Users/me/app")).toBe(false);
    expect(ok("compose", "-f", "/etc/compose.yaml", "up")).toBe(false);
    expect(ok("ps", "-H", "tcp://elsewhere:2375")).toBe(false);
    expect(checkSuggested(["run", "--privileged", "alpine"]).why).toContain(
      say("ai.copyToRun", { why: "" }).trim(),
    );
  });
});

describe("prompts", () => {
  const c = parse.container({
    Id: "a".repeat(64),
    Name: "/shop-api-1",
    State: { Status: "exited", ExitCode: 1 },
    Config: {
      Image: "shop-api:dev",
      Env: [
        "DATABASE_URL=postgres://shop:s3cr3t@db/shop",
        "JWT_SECRET=hunter2",
        "NODE_ENV=production",
      ],
    },
  });

  it("names variables but never sends their values", () => {
    const facts = containerFacts(c);
    expect(facts).toContain("DATABASE_URL, JWT_SECRET, NODE_ENV");
    expect(facts).not.toContain("s3cr3t");
    expect(facts).not.toContain("hunter2");
    expect(diagnosePrompt(c, ["boom"])).not.toContain("hunter2");
    const state = {
      engine: { info: null },
      containers: [c],
      images: [],
      volumes: [],
      networks: [],
      disk: [],
      context: "",
    };
    expect(engineFacts(state)).not.toContain("s3cr3t");
  });

  it("gives every tool an object schema with what it requires", () => {
    for (const tool of Object.values(TOOLS)) {
      expect(tool.schema.type).toBe("object");
      expect(Array.isArray(tool.schema.required)).toBe(true);
      expect(tool.name).toMatch(/^[a-z_]+$/);
    }
  });
});

describe("a compose stack's folder and files", () => {
  it("come from a container's labels only when written in full", () => {
    const labelled = (dir: string, files: string) =>
      parse.container({
        Id: "d".repeat(64),
        Name: "/shop-web-1",
        State: { Status: "running" },
        Config: {
          Image: "app",
          Labels: {
            "com.docker.compose.project": "shop",
            "com.docker.compose.project.working_dir": dir,
            "com.docker.compose.project.config_files": files,
          },
        },
      });
    const [plain] = stacksOf([labelled("/Users/me/shop", "/Users/me/shop/compose.yaml")], []);
    expect(plain).toMatchObject({ dir: "/Users/me/shop", files: ["/Users/me/shop/compose.yaml"] });
    const [crooked] = stacksOf([labelled("shop", "compose.yaml,/Users/me/../../etc/x.yaml")], []);
    expect(crooked).toMatchObject({ dir: "", files: [] });
    const [listed] = stacksOf([], [{ name: "shop", status: "running(1)", files: ["x.yaml"] }]);
    expect(listed?.files).toEqual([]);
  });
});

describe("the PATH setting", () => {
  it("keeps only folders written in full", () => {
    expect(ownPath("/opt/docker/bin:bin:./x:/a/../b:/usr/local/bin")).toBe(
      "/opt/docker/bin:/usr/local/bin",
    );
    expect(ownPath("")).toBe("");
  });
});

describe("a prompt in the person's language", () => {
  it("names the language the prose is wanted in, and stays English otherwise", async () => {
    const lines = ["boom"];
    expect(logsPrompt("web", lines)).not.toContain("Write the prose");
    useMessages(await words("ko"));
    try {
      expect(logsPrompt("web", lines)).toContain("Write the prose of your answer in Korean");
    } finally {
      useEnglish();
    }
  });
});
