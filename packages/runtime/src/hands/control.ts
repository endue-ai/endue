/**
 * Hand gestures at work (ADR 0510): while desk.hands.enabled is on, the camera tracks the hands,
 * the recogniser makes gestures of them, and each gesture does what its binding says. Gesture
 * control starts asleep: only a gesture bound to `hands.wake` (a held open palm) wakes it, and one
 * bound to `hands.sleep` (the hand dropped out of view) puts it back to sleep, so a hand that only
 * passes the camera does nothing. Pointer moves are coalesced, so a slow pointer never queues.
 * A watch (the HUD at the bottom right, hud.ts) hears the tracking, each frame with what the
 * recogniser reads in it, and each gesture with what it did.
 */
import type { Language } from "@endue-ai/bridge";
import type { Settings } from "../settings";
import {
  HANDS_BINDINGS,
  HANDS_ENABLED,
  HANDS_HAND,
  HANDS_SENSITIVITY,
  type HandBinding,
  resolveBindings,
} from "./bindings";
import { handsText } from "./copy";
import { type Look, Recogniser, type RecogniserOptions } from "./recognizer";
import type { Gesture, GestureEvent, HandsEnd, HandsFrame, HandsHost, PointerAct } from "./types";

/** What gesture control shows as it works: none of it acts. */
export interface HandsWatch {
  /** The camera is tracking, or has stopped. */
  tracking(on: boolean): void;
  /** One camera frame, and what the recogniser reads in it. */
  frame(frame: HandsFrame, look: Look): void;
  /** One gesture: its binding, what it did (none: nothing, as asleep), and whether control was
   * awake when it came. */
  gesture(
    event: GestureEvent,
    binding: HandBinding | undefined,
    act: Act | undefined,
    awake: boolean,
  ): void;
  /** Gesture control woke or went to sleep. */
  awake(awake: boolean): void;
}

export interface HandsDesk {
  host: HandsHost;
  settings: Pick<Settings, "get" | "set" | "onChange">;
  /** Run a desk command for the person; failures are its to report. */
  run(id: string, args?: unknown): unknown;
  /** Say something to the person (desk.notify). */
  notify(input: {
    caller: string;
    title: string;
    body?: string;
    level?: "info" | "warning" | "error";
  }): unknown;
  language(): Language;
  /** Hear whether gesture control is awake, for an indicator. */
  onAwake?(awake: boolean): void;
  /** Show how gesture control reads the hands and what each gesture did. */
  watch?: HandsWatch;
}

const POINTER: Record<string, PointerAct> = {
  "pointer.click": "click",
  "pointer.double": "double",
  "pointer.secondary": "secondary",
};

export function optionsOf(settings: Pick<Settings, "get">): RecogniserOptions {
  const hand = settings.get<unknown>(HANDS_HAND, "right") === "left" ? "left" : "right";
  const raw = settings.get<unknown>(HANDS_SENSITIVITY, 1);
  const sensitivity = typeof raw === "number" && Number.isFinite(raw) ? raw : 1;
  return { hand, sensitivity };
}

/** What one gesture does under `bindings`; the pure part of the control, for tests. */
export interface Act {
  pointer?: { act: PointerAct; x: number; y: number; lines?: number };
  command?: { id: string; args?: unknown };
  awake?: boolean;
}

export function actOf(
  binding: HandBinding | undefined,
  event: GestureEvent,
  awake: boolean,
): Act | undefined {
  if (!binding) return undefined;
  const { action } = binding;
  if (action === "hands.wake") return awake ? undefined : { awake: true };
  if (action === "hands.sleep") return awake ? { awake: false } : undefined;
  if (!awake) return undefined;
  const x = event.x ?? 0.5;
  const y = event.y ?? 0.5;
  if (action === "pointer.move") return { pointer: { act: "move", x, y } };
  if (action === "pointer.drag") {
    const act = event.phase === "start" ? "press" : event.phase === "end" ? "release" : "move";
    return { pointer: { act, x, y } };
  }
  if (action === "pointer.scroll") {
    if (event.phase !== "move" || !event.lines) return undefined;
    return { pointer: { act: "scroll", x, y, lines: event.lines } };
  }
  // The rest happen once: on a lasting gesture, when it starts.
  if (event.phase !== "once" && event.phase !== "start") return undefined;
  const act = POINTER[action];
  if (act) return { pointer: { act, x, y } };
  return { command: { id: action, ...(binding.args === undefined ? {} : { args: binding.args }) } };
}

/** Follow desk.hands.*: track while enabled. Returns the off. */
export function installHands(desk: HandsDesk): () => void {
  const { host, settings } = desk;
  let bindings = resolveBindings(settings.get<unknown>(HANDS_BINDINGS, []));
  let awake = false;
  let tracking: { stop(): Promise<void> } | undefined;
  let starting = false;
  let told = false;
  let pending: Act["pointer"] | undefined;
  let busy = false;
  const say = (key: "cameraRefused" | "noCamera" | "pointerRefused" | "ended", body?: string) =>
    desk.notify({
      caller: "desk",
      title: handsText(desk.language(), "title"),
      body: body ?? handsText(desk.language(), key),
      level: "warning",
    });

  const setAwake = (value: boolean) => {
    if (awake === value) return;
    awake = value;
    desk.onAwake?.(value);
    desk.watch?.awake(value);
  };
  const flush = () => {
    if (busy || !pending) return;
    const p = pending;
    pending = undefined;
    busy = true;
    host.pointer(p.act, p.x, p.y, p.lines).then(
      () => {
        busy = false;
        flush();
      },
      (error: unknown) => {
        busy = false;
        if (!told) {
          told = true;
          say("pointerRefused");
        }
        console.warn("desk: hands.pointer failed:", error);
      },
    );
  };
  const point = (p: NonNullable<Act["pointer"]>) => {
    // A move may be overtaken by the next; a press, release, click or scroll never is.
    if (pending && pending.act !== "move") {
      const before = pending;
      pending = undefined;
      host.pointer(before.act, before.x, before.y, before.lines).catch(() => undefined);
    }
    pending = p;
    flush();
  };
  const recogniser = new Recogniser(optionsOf(settings), (event) => {
    const binding = bindings.get(event.gesture as Gesture);
    const act = actOf(binding, event, awake);
    desk.watch?.gesture(event, binding, act, awake);
    if (!act) return;
    if (act.awake !== undefined) setAwake(act.awake);
    if (act.pointer) point(act.pointer);
    if (act.command) void desk.run(act.command.id, act.command.args);
  });

  const ended = (reason: HandsEnd) => {
    tracking = undefined;
    recogniser.reset();
    setAwake(false);
    desk.watch?.tracking(false);
    if (reason === "stopped") return;
    // The camera went: the switch goes off, so turning it on again starts afresh.
    settings.set(HANDS_ENABLED, false);
    say("ended");
  };
  const start = async () => {
    if (tracking || starting) return;
    starting = true;
    told = false;
    try {
      tracking = await host.start((frame) => {
        recogniser.feed(frame);
        desk.watch?.frame(frame, recogniser.look);
      }, ended);
      desk.watch?.tracking(true);
      if (!settings.get<boolean>(HANDS_ENABLED, false)) await stop();
    } catch (error) {
      console.warn("desk: hands.start failed:", error);
      settings.set(HANDS_ENABLED, false);
      say((error as { code?: string } | null)?.code === "not_found" ? "noCamera" : "cameraRefused");
    } finally {
      starting = false;
    }
  };
  const stop = async () => {
    const running = tracking;
    tracking = undefined;
    recogniser.reset();
    setAwake(false);
    if (running) desk.watch?.tracking(false);
    await running?.stop().catch(() => undefined);
  };
  const follow = () => {
    if (settings.get<boolean>(HANDS_ENABLED, false) === true) void start();
    else void stop();
  };
  const off = settings.onChange((keys) => {
    if (keys.includes(HANDS_BINDINGS))
      bindings = resolveBindings(settings.get<unknown>(HANDS_BINDINGS, []));
    if (keys.includes(HANDS_HAND) || keys.includes(HANDS_SENSITIVITY))
      recogniser.options = optionsOf(settings);
    if (keys.includes(HANDS_ENABLED)) follow();
  });
  follow();
  return () => {
    off();
    void stop();
  };
}
