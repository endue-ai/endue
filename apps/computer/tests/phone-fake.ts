// A phone behind a glass, for the phone's tests: screens of words at places, what pressing one leads
// to, a clock that moves only when somebody waits or reads, and the core's refusal of what pays.
import { StubError } from "./harness";

/** Where iPhone Mirroring shows the phone, in screen points. */
export const PHONE = { x: 900, y: 100, width: 320, height: 700 };
export const MIRROR = "com.apple.ScreenContinuity";
const DOC = { pid: 530, name: "TextEdit", bundleId: "com.apple.TextEdit" };
const APP = { pid: 77, name: "iPhone 미러링", bundleId: MIRROR };

// biome-ignore lint/suspicious/noExplicitAny: what a call carries, read field by field
export type Loose = any;
type Place = [text: string, x: number, y: number];
export interface Screen {
  shows: Place[];
  /** What pressing these words leads to. */
  to?: Record<string, string>;
  /** Where a scroll down, Return or a chord of the mirror's leads. */
  on?: Record<string, string>;
  /** Words its keys go to: typing leads there. */
  typed?: string;
}

const line = ([text, x, y]: Place) => {
  const width = [...text].length * 14;
  return { text, frame: { x: x - width / 2, y: y - 9, width, height: 18 }, confidence: 1 };
};

/** How long a reading of the screen and an act take, in milliseconds. */
const READS = 60;
const ACTS = 300;

export function fakePhone(
  screens: Record<string, Screen>,
  options: { at?: string; running?: boolean; slow?: number } = {},
) {
  let clock = 0;
  let at = options.at ?? "home";
  let running = options.running ?? false;
  let front = DOC.pid;
  /** Readings that still show the screen before, as one that slides in does. */
  let late = 0;
  let before = at;
  const acts: { method: string; params: Loose; hers: boolean; at: number }[] = [];
  const told: [string, Loose][] = [];
  const kept: Record<string, unknown> = {};

  const go = (to: string | undefined) => {
    if (!to) return;
    before = at;
    late = options.slow ?? 1;
    at = to;
  };
  const screen = () => screens[late > 0 ? before : at] as Screen;
  const apps = () => [
    { ...DOC, active: front === DOC.pid },
    ...(running ? [{ ...APP, active: front === APP.pid }] : []),
  ];

  const see = async (method: string, _params?: Record<string, unknown>): Promise<Loose> => {
    if (method === "computer.apps.list") return { apps: apps() };
    if (method === "computer.windows") {
      const window = { id: 5, pid: APP.pid, layer: 0, bounds: PHONE, title: "" };
      return { windows: running ? [window] : [], displays: [] };
    }
    if (method === "computer.screen.text") {
      clock += READS;
      const lines = screen().shows.map(line);
      late = Math.max(0, late - 1);
      return { lines, bounds: PHONE, truncated: false };
    }
    throw new StubError("unsupported", method);
  };

  const pressed = ({ x, y }: { x: number; y: number }) => {
    // As the core reads it: the words there, or the name under an icon.
    const words = screens[at]?.shows ?? [];
    const near = words.find(([, wx, wy]) => Math.abs(wx - x) < 60 && wy - y <= 48 && y - wy < 12);
    const name = near?.[0] ?? "";
    if (/결제|주문하기/.test(name))
      throw new StubError("permission_denied", "paying and ordering on the phone are the person's");
    go(screens[at]?.to?.[name]);
  };

  const act = async (method: string, params: Loose, invocation: Loose): Promise<Loose> => {
    acts.push({ method, params, hers: invocation !== undefined, at: clock });
    clock += ACTS;
    if (method === "computer.apps.launch") {
      running = true;
      front = APP.pid;
    } else if (method === "computer.apps.activate") front = params.pid;
    else if (method === "computer.input.click") pressed(params);
    else if (method === "computer.input.keys") go(screens[at]?.on?.[params.keys[0]]);
    else if (method === "computer.input.scroll")
      go(screens[at]?.on?.[params.dy > 0 ? "down" : "up"]);
    else if (method === "computer.input.type") go(screens[at]?.typed);
    return { summary: method, events: 1, app: APP };
  };

  return {
    act,
    see,
    acts,
    /** What she pressed, by its words as the screen had them. */
    told,
    kept,
    clock: () => clock,
    front: () => front,
    at: () => at,
    show: (name: string) => go(name),
    around: {
      settings: {
        get: async (key: string) => kept[key],
        set: async (key: string, value: unknown) => {
          kept[key] = value;
        },
      },
      t: (key: string, vars?: Record<string, string>) =>
        vars ? `${key} ${Object.values(vars).join(" ")}` : key,
      call: async (command: string, args: object) => {
        told.push([command, args]);
        return {};
      },
      pause: async (ms: number) => {
        clock += ms;
      },
    },
    now: () => clock,
    running: async () => apps(),
  };
}

/** A delivery app with an order to put in the cart again, as the mockup plays it. */
export const DELIVERY: Record<string, Screen> = {
  home: {
    shows: [
      ["배달한끼", 960, 235],
      ["지도", 1060, 235],
      ["사진", 1160, 236],
      ["메모", 960, 335],
    ],
    to: { 배달한끼: "front" },
    on: { "cmd+3": "search" },
  },
  front: {
    shows: [
      ["배달한끼", 1060, 150],
      ["오늘은 뭐 먹지?", 1060, 260],
      ["홈", 960, 760],
      ["주문내역", 1060, 760],
    ],
    to: { 주문내역: "orders" },
    on: { "cmd+3": "search" },
  },
  orders: {
    shows: [
      ["주문내역", 1060, 150],
      ["김치찌개 2인분", 1040, 260],
      ["같은 메뉴 담기", 1060, 330],
    ],
    to: { "같은 메뉴 담기": "added" },
  },
  added: {
    shows: [
      ["주문내역", 1060, 150],
      ["장바구니 보기", 1060, 740],
    ],
    to: { "장바구니 보기": "cart" },
  },
  cart: {
    shows: [
      ["장바구니", 1060, 150],
      ["합계 21,000원", 1060, 600],
      ["35분 후 도착 예정", 1060, 640],
      ["결제하기", 1060, 740],
    ],
  },
  search: { shows: [["검색", 1060, 180]], typed: "listed" },
  listed: {
    shows: [
      ["배달한끼", 960, 180],
      ["배달한끼", 1060, 300],
    ],
    on: { return: "front" },
  },
};
