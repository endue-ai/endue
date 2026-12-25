// The Computer app itself (apps/computer), run by Node for the computer tasks (computer_tasks.rs):
// its own tools, as the desk's window runs them. A line of stdin is a message of the core's, a line of
// stdout one of the app's: `{ id, method, params }`, answered `{ id, result }` or `{ id, error }`, and
// each event as the core sends it. `{ "ready": true }` once the app registered its commands.
import { registerHooks } from "node:module";
import { createInterface } from "node:readline";

/** The one thing the app takes from the SDK, which the desk's build finds for it. */
const sdk = new URL("../../../../packages/app-sdk/src/answer-with.ts", import.meta.url).href;
registerHooks({
  resolve: (name, context, next) =>
    name === "@endue-ai/app-sdk" ? { url: sdk, shortCircuit: true } : next(name, context),
});
const { fitShown, isAnswer } = await import(sdk);
const { createComputer } = await import("../../../../apps/computer/ui/app.js");

const say = (/** @type {unknown} */ message) =>
  process.stdout.write(`${JSON.stringify(message)}\n`);

/** @type {Map<number, { resolve: (result: any) => void, reject: (error: Error) => void }>} */
const asked = new Map();
/** @type {Set<(event: any) => void>} */
const listeners = new Set();
/** @type {Map<string, (args: unknown, from?: any) => unknown>} */
const handlers = new Map();

let count = 0;
const bridge = {
  call: (/** @type {string} */ method, /** @type {unknown} */ params) =>
    new Promise((resolve, reject) => {
      count += 1;
      asked.set(count, { resolve, reject });
      say({ id: count, method, params });
    }),
  onEvent(/** @type {(event: any) => void} */ listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** Answer an invocation as the SDK does (packages/app-sdk/src/commands.ts). @param {any} data */
async function invoked({ id, args, ...from }) {
  const answer = { invocationId: from.invocationId };
  try {
    const handler = handlers.get(id);
    if (!handler) throw new Error(`${id} has no handler`);
    const made = await handler(args ?? {}, from);
    const shown = isAnswer(made) ? made.shown : undefined;
    const result = isAnswer(made) ? made.result : made;
    Object.assign(answer, result === undefined ? {} : { result }, fitShown(shown, true));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    Object.assign(answer, { error: { code: "failed", message } });
  }
  // The turn may have ended meanwhile: there is nobody left to answer then.
  await bridge.call("cmd.answer", answer).catch(() => {});
}

createInterface({ input: process.stdin })
  .on("line", (line) => {
    const { id, result, error, ...event } = JSON.parse(line);
    if (event.event) {
      if (event.event === "cmd.invoked") void invoked(event.data);
      for (const listener of listeners) listener(event);
      return;
    }
    const one = asked.get(id);
    asked.delete(id);
    if (error) one?.reject(Object.assign(new Error(error.message), { code: error.code }));
    else one?.resolve(result);
  })
  .on("close", () => process.exit(0));

const app = createComputer(
  {
    bridge,
    settings: { get: async () => undefined, set: async () => {}, onChange: () => () => {} },
    messages: {
      t: (/** @type {string} */ id) => id,
      language: () => "en",
      onChange: () => () => {},
    },
    commands: {
      on(name, handler) {
        handlers.set(name, handler);
        return () => handlers.delete(name);
      },
    },
  },
  { show() {}, status() {} },
);
await app.ready;
while (asked.size > 0) await new Promise((resolve) => setTimeout(resolve, 5));
say({ ready: true });
