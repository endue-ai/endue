// @vitest-environment jsdom
// How the last thing went: a sentence on the status bar, a failure on the line over it with why and
// the button that helps, and a repository that could not be read again, over the one last read.
import { beforeEach, describe, expect, it } from "vitest";
import { StubError } from "../../../packages/bridge/src/index";
import { createActions } from "../ui/actions.js";
import { createApp } from "../ui/app.js";
import { createStatusbar, createTrouble } from "../ui/view-chrome.js";
import { useEnglish, words } from "./words";

type Exit = { code?: number; stdout?: string; stderr?: string };
type Event = { event: string; data: Record<string, unknown> };

const BRANCH = "# branch.oid 1111\0# branch.head main\0# branch.upstream origin/main\0";

/** What git answers by its command, or an error the desk refuses to start it with. */
let git: Record<string, Exit | Error>;

beforeEach(() => {
  useEnglish();
  git = { "rev-parse": { stdout: "/work/repo\n" }, status: { stdout: BRANCH } };
  document.body.innerHTML =
    '<div id="notice" class="desk-status-line" role="status"></div><footer id="bar"></footer>';
});

function mount() {
  let emit = (_event: Event) => {};
  let next = 0;
  const bridge = {
    onEvent: (listener: typeof emit) => {
      emit = listener;
    },
    call: async (method: string, params: { args?: string[] }) => {
      if (method === "perm.request") return { granted: false };
      const args = params.args ?? [];
      const known = args.find((arg) => arg in git);
      const answer = known === undefined ? {} : git[known];
      if (answer instanceof Error) throw answer;
      const procId = `p${++next}`;
      queueMicrotask(() => {
        for (const stream of ["stdout", "stderr"] as const)
          if (answer?.[stream])
            emit({
              event: "proc.output",
              data: { procId, stream, data: answer[stream], encoding: "utf8" },
            });
        emit({ event: "proc.exit", data: { procId, code: answer?.code ?? 0 } });
      });
      return { procId };
    },
  };
  const app = createApp({ bridge, state: { get: () => ({}), set: () => {} } } as never);
  const line = document.getElementById("notice") as HTMLElement;
  createTrouble(app, line);
  createStatusbar(app, document.getElementById("bar") as HTMLElement);
  const text = (selector: string) => line.querySelector(selector)?.textContent ?? "";
  const press = (name: string) =>
    [...line.querySelectorAll("button")]
      .find((button) => (button.getAttribute("aria-label") ?? button.textContent) === name)
      ?.click();
  return { app, actions: createActions(app), line, text, press };
}

const bar = () => document.getElementById("bar")?.textContent ?? "";

describe("the status line", () => {
  it("gives git's own words as the reason, and all of its lines in Details", async () => {
    const stderr = [
      "remote: Permission to endue-ai/endue.git denied.",
      "fatal: unable to access 'https://github.com/endue-ai/endue.git/': error: 403",
      "hint: Ask for access.",
    ].join("\n");
    git.push = { code: 128, stderr };
    const { app, actions, line, text, press } = mount();
    await app.open("/work/repo");
    await actions.push();
    expect(text(".desk-error-title")).toBe(
      "git push did not go through. remote: Permission to endue-ai/endue.git denied. " +
        "unable to access 'https://github.com/endue-ai/endue.git/': error: 403",
    );
    expect(text("details pre")).toBe(stderr);
    expect(bar()).not.toContain("git push");
    // It stays through the refresh after it, until it is put away.
    await app.refresh();
    expect(line.querySelector("[role=alert]")).not.toBeNull();
    press("Close");
    expect([line.childElementCount, app.get().trouble]).toEqual([0, null]);
  });

  it("names the command, not the options before it, and says a sentence that worked on the bar", async () => {
    git.restore = { code: 1, stderr: "error: could not lock config file" };
    const { app, line, text } = mount();
    await app.open("/work/repo");
    const run = () => app.git.run(["--literal-pathspecs", "restore", "--", "a.txt"]);
    await app.act("Discarded.", run);
    expect(text(".desk-error-title")).toContain("git restore did not go through.");
    git.restore = {};
    await app.act("Discarded.", run);
    expect(line.childElementCount).toBe(0);
    expect(bar()).toContain("Discarded.");
  });

  it("warns of what git needs first", async () => {
    git.status = { stdout: "# branch.oid 1111\0# branch.head (detached)\0" };
    const { app, actions, line } = mount();
    await app.open("/work/repo");
    await actions.push();
    const panel = line.querySelector(".desk-error-panel");
    expect(panel?.getAttribute("data-tone")).toBe("warning");
    expect(panel?.textContent).toContain(words("push.needBranch"));
  });

  it("keeps the repository it last read, with Try again, when it cannot read it again", async () => {
    const { app, line, text, press } = mount();
    await app.open("/work/repo");
    git.status = new StubError("io_error", "git: Input/output error (os error 5)");
    await app.refresh();
    expect(app.get().snapshot?.status.branch).toBe("main");
    expect(text(".desk-error-title")).toContain(
      `${words("failed.refresh")}. ${words("error.couldNotRun", { program: "git" })}`,
    );
    git.status = { stdout: BRANCH };
    press("Try again");
    await expect.poll(() => line.childElementCount).toBe(0);
  });

  it("says why another repository did not open and stays on the open one", async () => {
    const { app, text } = mount();
    await app.open("/work/repo");
    git["rev-parse"] = { code: 128, stderr: "fatal: not a git repository: .git" };
    await expect(app.open("/work/none")).rejects.toThrow("/work/none is not a Git repository.");
    expect(app.get().repo).toBe("/work/repo");
    expect(text(".desk-error-title")).toBe(
      `${words("welcome.failed")}. ${words("error.notRepo", { path: "/work/none" })}`,
    );
  });
});

describe("why git did not start", () => {
  const failsWith = async (error: Error) => {
    git["rev-parse"] = error;
    const { app } = mount();
    const said = await app.open("/work/gone").catch((e: Error) => e);
    return said instanceof Error ? said.message : "it opened";
  };

  it("tells a folder that is gone from a git that is not installed", async () => {
    expect(
      await failsWith(new StubError("not_found", "git: No such file or directory (os error 2)")),
    ).toBe(words("error.folderGone", { path: "/work/gone" }));
    expect(await failsWith(new StubError("not_found", "git: no such program"))).toBe(
      words("error.noGit"),
    );
  });

  it("keeps the desk's reason, a permission that was not given among them", async () => {
    expect(await failsWith(new StubError("permission_denied", "no grant"))).toBe(
      "Could not run git. Permission to do this has not been given.",
    );
  });
});
