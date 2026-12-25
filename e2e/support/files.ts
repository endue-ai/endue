import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "@wdio/globals";
import { cefBinary } from "./cef";
import { dataFile } from "./desk";
import { appEnv, HOME_VAR } from "./driver";
import { newsTold } from "./news";
import { run } from "./windows";

const root = fileURLToPath(new URL("../..", import.meta.url));

/** Open a fixture from the OS as the person and return the buffer whose first visit completed. */
export async function openFile(path: string): Promise<string> {
  const home = process.env[HOME_VAR];
  if (!home) throw new Error(`${HOME_VAR} is not set: run the specs through just test-app-e2e`);
  // The spec wrote the file a moment ago: told of late, its app would read it again from its start.
  await newsTold(dirname(path));
  execFileSync(cefBinary(root), [path], {
    env: appEnv(root, home, "init-no-first-run.yaml"),
    timeout: 10_000,
  });
  const name = `~/${relative(realpathSync(home), realpathSync(path)).split(sep).join("/")}`;
  return browser.waitUntil(
    async () => {
      // The desk records a recent file after the opener has finished reading it.
      const store = dataFile("store.json") as
        | { desk?: { "files.recent"?: Array<{ path: string }> } }
        | undefined;
      if (!store?.desk?.["files.recent"]?.some((entry) => entry.path === name)) return false;
      const buffers = (await run("desk.buffers.list")) as Array<{ id: string; path?: string }>;
      return buffers.find((buffer) => buffer.path === name)?.id ?? false;
    },
    { timeout: 20_000, timeoutMsg: `the desk never finished opening ${name}` },
  );
}
