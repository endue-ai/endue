// Mounts the memory inspector on the SDK's test host over the fixture memory (fixtures.ts). The view
// records what it was asked to show; every confirmation is answered as the test says. The SDK is
// imported by its workspace path.

import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import type { ConfirmOptions, Status } from "../../../packages/ui/src/index";
import { createMemory, type Shown } from "../ui/controller.js";
import { catalogs } from "./english";
import { fixture, memoryHandlers } from "./fixtures";

export { type Entry, fixture } from "./fixtures";

export interface Mounted {
  host: TestHost;
  shown: Shown[];
  statuses: Status[];
  /** The buttons the status line offered (Undo), newest last. */
  acts: Array<{ label: string; run(): void }>;
  asked: ConfirmOptions[];
  app: ReturnType<typeof createMemory>;
  last(): Shown;
  methods(): string[];
}

/** The inspector on the test host; `answer` is the person's answer to every confirmation. */
export async function mount(
  entries = fixture(),
  answer = true,
  refuse: Parameters<typeof createTestHost>[0]["refuse"] = {},
): Promise<Mounted> {
  const host = createTestHost({
    appId: "endue.memory",
    handlers: memoryHandlers(entries),
    refuse,
    messages: { folder: "messages", catalogs },
  });
  const shown: Shown[] = [];
  const statuses: Status[] = [];
  const acts: Mounted["acts"] = [];
  const asked: ConfirmOptions[] = [];
  let app: ReturnType<typeof createMemory> | undefined;
  await defineUiApp(
    {
      async mount(ctx) {
        const view = {
          show: (s: Shown) => shown.push(s),
          status: (said: Status, act?: Mounted["acts"][number]) => {
            statuses.push(said);
            if (act) acts.push(act);
          },
        };
        app = createMemory(ctx, view, async (question) => {
          asked.push(question);
          return answer;
        });
        await app.ready;
      },
    },
    host.transport,
  );
  await host.settle();
  if (!app) throw new Error("the inspector did not mount");
  return {
    host,
    shown,
    statuses,
    acts,
    asked,
    app,
    last: () => {
      const latest = shown.at(-1);
      if (!latest) throw new Error("nothing shown yet");
      return latest;
    },
    methods: () => host.calls.map((call) => call.method).filter((m) => m.startsWith("memory.")),
  };
}
