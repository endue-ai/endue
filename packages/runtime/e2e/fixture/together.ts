// The shell page's ?together=1 (ADR 0964): a shopping list Eris made (local.list), a friend whose
// Eris is connected, and what the core does of friends.* and app.*, so that a spec plays the friend:
// it sees what this desk sent, answers it, and sends what the friend's Eris would. The fixture
// server (vite.config.ts) serves the list's page for it and for the copy of a friend's. Never
// shipped.
import type { AppInfo, AppManifest, AppSaveFile, FriendMessage } from "@endue-ai/bridge";
import type { BrowserCore } from "../../src/bridge/core";
import { appOf, readMake } from "../../src/eris-make/model";

export const LIST = "local.list";
const ITEMS = ["우유", "달걀 한 판", "대파", "두부 두 모"];
const FRIEND = {
  id: "did:wba:endue.id:agents:minji",
  handle: "minji",
  name: "민지",
  since: "2026-10-01T00:00:00Z",
  freeTimes: true,
};

/** The list as desk.eris.app.make saves it. */
export function list(): { manifest: AppManifest; files: AppSaveFile[] } {
  const made = readMake({
    name: "장보기 목록",
    template: "checklist",
    data: { items: ITEMS, hint: "살 것 더하기" },
  });
  return appOf(made, LIST, "ko", { width: 470, height: 440, icon: "tasks" });
}

export interface TogetherFake {
  handlers: Record<string, (params: never) => unknown>;
  /** What this desk sent the friend, and answered them. */
  sent: { task?: string; message?: FriendMessage; waiting?: boolean }[];
  /** The friend's Eris sends `message`. */
  says(message: FriendMessage): void;
  /** The friend's Eris answers this desk's message `task`: their person is asked, or `message`. */
  answers(task: string, message?: FriendMessage): void;
}

export function togetherFake(core: () => BrowserCore): TogetherFake {
  const sent: TogetherFake["sent"] = [];
  const files = new Map([[LIST, list().files]]);
  let number = 0;
  const emit = (event: string, data: object) => core().stub.emit({ event, data } as never);
  const status = {
    state: "on",
    me: { handle: "sky", name: "하늘" },
    friends: [FRIEND],
    waiting: [],
    asked: [],
  };
  const changed = (app: string, change: string, revision: number) =>
    emit("app.changed", { app, change, revision });
  const infoOf = (id: string) => core().apps.find((app) => app.id === id);
  return {
    sent,
    says: (message) => {
      number += 1;
      emit("friends.message", { task: `theirs-${number}`, from: FRIEND, message });
    },
    answers: (task, message) =>
      emit("friends.answered", { task, ...(message ? { message } : { waiting: true }) }),
    handlers: {
      "friends.status": () => ({ status }),
      "friends.send": ({ message }: { message: FriendMessage }) => {
        number += 1;
        const task = `mine-${number}`;
        sent.push({ task, message });
        // What needs no person is taken at once.
        if (message.kind !== "app.open")
          setTimeout(() => emit("friends.answered", { task, message: { kind: "ok" } }), 0);
        return { task };
      },
      "friends.reply": (params: { task: string }) => {
        sent.push(params);
        return {};
      },
      "app.source": ({ app }: { app: string }) => {
        const manifest = infoOf(app)?.manifest;
        const digest = "0".repeat(64);
        return { app, version: "0.1.0", versions: [], manifest, files: files.get(app), digest };
      },
      "app.save": ({ manifest, files: saved }: { manifest: AppManifest; files: AppSaveFile[] }) => {
        const { id } = manifest;
        const before = infoOf(id);
        const revision = (before?.revision ?? 0) + 1;
        const more = { status: "ready", enabled: true, builtIn: false } as const;
        const info: AppInfo = { id, ...more, revision, manifest };
        files.set(id, saved);
        if (before) Object.assign(before, info);
        else core().apps.push(info);
        changed(id, before ? "updated" : "installed", revision);
        return { app: info };
      },
      "app.remove": ({ app }: { app: string }) => {
        const { apps } = core();
        apps.splice(
          apps.findIndex(({ id }) => id === app),
          1,
        );
        changed(app, "removed", 0);
        return {};
      },
    },
  };
}
