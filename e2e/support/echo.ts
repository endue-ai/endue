// examples/brain-echo, the stand-in brain a spec starts for itself: where it listens is this worker's
// own (wdio.conf.ts picks the port and points the app's `DESK_ECHO_URL` there), so desks side by side
// never answer each other's lines.
import { type ChildProcess, spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ECHO_VAR } from "./driver";

const SERVER = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../examples/brain-echo/server.mjs",
);

/** The port of this worker's echo brain. */
export function echoPort(): number {
  const port = Number(process.env[ECHO_VAR]);
  if (!port) throw new Error(`${ECHO_VAR} is not set: name the spec in wdio.conf.ts's ECHO`);
  return port;
}

/** Start it; it says where it listens once it does. */
export function startEcho(): Promise<ChildProcess> {
  const server = spawn(process.execPath, [SERVER, "--port", String(echoPort())], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  return new Promise((listening, failed) => {
    server.once("error", failed);
    server.once("exit", (code) => failed(new Error(`brain-echo ended with ${code}`)));
    server.stdout?.once("data", () => listening(server));
  });
}
