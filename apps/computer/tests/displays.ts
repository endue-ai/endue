// Two displays with an app's window on each, and the tools run over them with every call kept.
import { type Call, mount, type Partly, partly } from "./harness";

export const MAIN = { x: 0, y: 0, width: 1440, height: 900 };
export const LEFT = { x: -1920, y: 0, width: 1920, height: 1080 };
const display = (id: number, bounds: object, main: boolean) => ({ id, bounds, main, scale: 2 });
const window = (id: number, pid: number, bounds: object, more = {}) => ({
  id,
  pid,
  app: pid === 412 ? "Safari" : "TextEdit",
  bounds,
  layer: 0,
  onScreen: true,
  ...more,
});
/** Safari's window on the left display, TextEdit's on the main one. */
export const two: Partly = {
  "computer.windows": () => ({
    displays: [display(1, MAIN, true), display(2, LEFT, false)],
    windows: [
      window(21, 412, { x: -1800, y: 100, width: 1700, height: 900 }),
      window(22, 530, { x: 200, y: 150, width: 600, height: 500 }),
    ],
  }),
};

type Looked = {
  screen: Record<string, unknown>;
  elements: unknown[];
  note?: string;
};

/** The tools, with every call kept, the replaced ones too. */
export async function desk(handlers: Partly, settings?: Record<string, unknown>) {
  const kept: Call[] = [];
  const over = Object.fromEntries(
    Object.entries(handlers).map(([method, answer]) => [
      method,
      (params: never) => {
        kept.push({ method, params });
        return answer(params);
      },
    ]),
  );
  const { host, computer } = await mount({ handlers: partly(over), settings });
  const call = (method: string) =>
    [...computer(method), ...kept.filter((c) => c.method === method)].at(-1)?.params;
  const run = (tool: string, args: Record<string, unknown> = {}) =>
    host.invoke(`endue.computer.${tool}`, args) as Promise<Looked & Record<string, unknown>>;
  return { run, call };
}
