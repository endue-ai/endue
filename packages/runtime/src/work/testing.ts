/**
 * The core's `work.*` for a test or a fixture page (ADR 0892): `folder` starts in one, `open` is a
 * computer that keeps no program in the folder (Linux), anything else has folders worked in before
 * and none set. The system's own window to pick a folder picks `picked`, or answers cancelled.
 */
import {
  type BridgeEvent,
  StubError,
  type StubHandlers,
  type WorkFolder,
  type WorkRun,
} from "@endue-ai/bridge";

const folder = (path: string, more: Partial<WorkFolder> = {}): WorkFolder => ({
  path,
  name: path.split("/").at(-1) ?? path,
  access: "edit",
  ...more,
});

export interface WorkFake {
  handlers: StubHandlers;
  /** What the person picks in the system's window next: null closes it. */
  picked: string | null;
  runs: WorkRun[];
  /** Every `work.set` as it was asked. */
  given: { path: string; access: string; keep?: boolean }[];
}

export function workFake(emit: (event: BridgeEvent) => void, kind: string): WorkFake {
  const recent = [
    folder("~/code/desk", { branch: "main" }),
    folder("~/code/website", { branch: "feature/pricing", access: "read" }),
    folder("~/Documents/논문 초안"),
  ];
  let now: WorkFolder | undefined = kind === "folder" ? recent[0] : undefined;
  const changed = () =>
    emit({ event: "work.changed", data: now ? { folder: now } : {} } as BridgeEvent);
  const fake: WorkFake = {
    picked: "~/code/api",
    runs: [],
    given: [],
    handlers: {
      "work.get": () => ({
        ...(now ? { folder: now } : {}),
        recent,
        confined: kind !== "open",
        runs: fake.runs,
      }),
      "work.set": ({ path, access, keep }) => {
        fake.given.push({ path, access, ...(keep === undefined ? {} : { keep }) });
        if (path === "~" || path === "/")
          throw new StubError("invalid_value", `${path} is a whole disk or the home folder`);
        if (path.endsWith("/gone")) throw new StubError("not_found", `there is no folder ${path}`);
        const known = recent.find((one) => one.path === path);
        const kept = keep ?? now?.kept;
        now = { ...(known ?? folder(path)), access, ...(kept ? { kept } : {}) };
        if (!kept) delete now.kept;
        changed();
        return { folder: now };
      },
      "work.clear": () => {
        const cleared = now !== undefined;
        now = undefined;
        fake.runs = [];
        changed();
        return { cleared };
      },
      "work.stop": ({ runId }) => {
        const stopped = fake.runs.some((run) => run.runId === runId);
        fake.runs = fake.runs.filter((run) => run.runId !== runId);
        emit({ event: "work.run", data: { runId, kind: "ended", stopped: true } } as BridgeEvent);
        return { stopped };
      },
      "dialog.open": () =>
        fake.picked === null
          ? { cancelled: true, paths: [] }
          : { cancelled: false, paths: [fake.picked] },
    },
  };
  return fake;
}
