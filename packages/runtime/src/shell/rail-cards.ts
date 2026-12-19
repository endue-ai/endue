/**
 * What opens beside a rail tile (ADR 0710): the same thing, larger, with its controls. The clock:
 * today's events and a timer to start; a timer: each one with Cancel; the work in progress: each
 * task (a press opens its agent) and run, and with each thing in one place (ADR 0816) Eris's work
 * and Fleet's, with the ways to her task panel and Fleet; the sound: quieter, louder, mute and the tracks; the battery and Wi-Fi: the
 * battery's time left, Wi-Fi, Bluetooth, light or dark, and the System app. A control shows only
 * where its command is there to run; a command that fails says so in a notice (gesture.ts).
 */
import { arrangeIcon } from "../arrange/icons";
import { arrangeActions, runArrange } from "../arrange/menu";
import { runGesture } from "../gesture";
import { ADD as ADD_PROMISE, CANCEL as CANCEL_PROMISE } from "../promise/commands";
import { agentName, isOpen, selectAgent } from "../system/agents";
import type { ShellCtx } from "./context";
import type { CopyKey } from "./copy";
import { type Child, h } from "./dom";
import { oneEdge } from "./edges";
import { icon } from "./icons";
import type { RailSources } from "./rail-sources";
import { leftOf, timeOf } from "./rail-tiles";
import type { DeskState, RailId } from "./state";
import { herWork } from "./task-detail";
import { TASKS_COMMAND } from "./task-panel";

/** The timers the clock's card offers, in minutes. */
export const TIMER_MINUTES = [5, 25, 50] as const;

const row = (...children: Child[]) => h("div", { class: "pop-row" }, ...children);
const muted = (text: string) => h("span", { class: "pop-muted" }, text);
const text = (words: string) => h("span", { class: "pop-text" }, words);
const title = (words: string) => h("div", { class: "pop-title" }, words);
const rule = () => h("div", { class: "pop-divider", role: "separator" });

export interface CardDeps {
  ctx: ShellCtx;
  sources: RailSources;
}

function card(deps: CardDeps) {
  const { ctx, sources } = deps;
  const tr = (key: CopyKey, vars?: Record<string, string | number>) => ctx.tr(key, vars);
  const has = (id: string) =>
    typeof ctx.runtime.commands.has === "function" && ctx.runtime.commands.has(id);
  /** Run a command as the person's press; the rail looks at the computer again after it. */
  const run = (id: string, args?: unknown) =>
    void runGesture(ctx.runtime, id, args).then(() => sources.refresh());
  const button = (
    key: string,
    words: string,
    press: () => void,
    more: Record<string, string> = {},
  ) =>
    h(
      "button",
      { class: "btn btn-outline btn-xs", type: "button", "data-key": key, onClick: press, ...more },
      words,
    );
  const actions = (...children: Child[]) => h("div", { class: "rail-actions" }, ...children);
  return { tr, has, run, button, actions };
}

function clockCard(deps: CardDeps, s: DeskState): Child[] {
  const { tr, has, run, button, actions } = card(deps);
  const { sources } = deps;
  const events = sources.today();
  const calendar = sources.calendar();
  return [
    title(tr("cardToday")),
    ...events.map((event) =>
      row(
        h("span", { class: "rail-event-time" }, timeOf(s.lang, Date.parse(event.start))),
        text(event.title),
        event.location ? muted(event.location) : null,
      ),
    ),
    calendar === "on" && events.length === 0
      ? row(h("span", { class: "pop-muted rail-empty" }, tr("cardNoEvents")))
      : null,
    actions(
      calendar === "off"
        ? button("rail-calendar-ask", tr("cardCalendarAsk"), () => void sources.askCalendar())
        : null,
      has("endue.calendar.open")
        ? button("rail-calendar-open", tr("cardCalendarOpen"), () => run("endue.calendar.open"))
        : null,
    ),
    has(ADD_PROMISE)
      ? [
          rule(),
          title(tr("cardTimer")),
          actions(
            TIMER_MINUTES.map((n) =>
              button(`rail-timer-${n}`, tr("cardMinutes", { n }), () =>
                run(ADD_PROMISE, { timer: true, inMinutes: n, about: tr("cardTimerAbout", { n }) }),
              ),
            ),
          ),
        ]
      : null,
  ];
}

function timerCard(deps: CardDeps): Child[] {
  const { tr, has, run, button } = card(deps);
  const { now, timers } = deps.sources.facts();
  return [...timers]
    .sort((a, b) => a.at - b.at)
    .map((timer) =>
      row(
        text(timer.label),
        muted(leftOf(timer.at - now)),
        has(CANCEL_PROMISE)
          ? button(`rail-timer-cancel-${timer.id}`, tr("cardCancel"), () =>
              run(CANCEL_PROMISE, { id: timer.id }),
            )
          : null,
      ),
    );
}

function progressCard(deps: CardDeps, s: DeskState): Child[] {
  const { tr, has, run, button, actions } = card(deps);
  const { ctx } = deps;
  const now = deps.sources.facts().now;
  // With each thing in one place (ADR 0816), her work and Fleet's are here too.
  const one = oneEdge(ctx.runtime.settings);
  const tasks = s.tasks.filter(isOpen).map((t) =>
    h(
      "button",
      {
        class: "pop-row menu-item rail-work-row",
        type: "button",
        "data-key": `rail-work-${t.id}`,
        onClick: () => {
          ctx.store.set({ popover: null });
          selectAgent(ctx, t.targetAgentId);
        },
      },
      h("span", { class: `dot ${t.status === "working" ? "dot-active" : "dot-idle"}` }),
      text(t.goal ?? agentName(s, t.targetAgentId)),
      muted(
        t.status === "working"
          ? t.progress === undefined
            ? tr("statusWorking")
            : `${Math.round(t.progress * 100)}%`
          : tr(t.status === "input_required" ? "statusInputRequired" : "statusSubmitted"),
      ),
    ),
  );
  const runs = s.localRuns
    .filter((r) => r.state === "running")
    .map((r) =>
      row(
        h("span", { class: "dot dot-active" }),
        text(
          `${s.localAgents.find((a) => a.id === r.agent)?.name ?? r.agent} · ${r.prompt.split("\n")[0] ?? ""}`,
        ),
        muted(leftOf(now - Date.parse(r.startedAt))),
      ),
    );
  const her = one ? herWork(s.erisTasks, s.helpers) : { waiting: 0, working: 0 };
  const fleet = one && s.fleet.on ? s.fleet.total : 0;
  const hers =
    her.waiting || her.working
      ? row(
          h("span", { class: `dot ${her.waiting ? "dot-warning" : "dot-active"}` }),
          text(tr("cardHerWork")),
          muted(tr("cardHerCount", { r: her.working, w: her.waiting })),
        )
      : null;
  const needs = fleet
    ? row(h("span", { class: "dot dot-warning" }), text(tr("fleetNeeds", { n: fleet })))
    : null;
  const empty =
    one && !tasks.length && !runs.length && !hers && !needs
      ? row(h("span", { class: "pop-muted rail-empty" }, tr("cardNoWork")))
      : null;
  return [
    hers,
    ...tasks,
    ...runs,
    needs,
    empty,
    actions(
      one && has(TASKS_COMMAND)
        ? button("rail-her-tasks", tr("cardHerTasks"), () => {
            ctx.store.set({ popover: null });
            run(TASKS_COMMAND);
          })
        : null,
      has("desk.fleet.open")
        ? button("rail-fleet", tr("cardFleet"), () => run("desk.fleet.open"))
        : null,
    ),
  ];
}

function soundCard(deps: CardDeps): Child[] {
  const { tr, has, run, button, actions } = card(deps);
  const system = deps.sources.facts().system;
  if (!system) return [];
  const step = (change: number) => {
    deps.sources.guess({
      volume: Math.max(0, Math.min(100, system.volume + change)),
      muted: false,
    });
    run("endue.system.volume", { change });
  };
  const media = (key: string, glyph: string, words: string, id: string) =>
    h(
      "button",
      {
        class: "icon-button rail-media",
        type: "button",
        "data-key": key,
        "aria-label": words,
        onClick: () => run(id),
      },
      icon(glyph, 16),
    );
  return [
    row(text(tr("tileSound")), muted(system.muted ? tr("tileMuted") : `${system.volume}%`)),
    actions(
      button("rail-quieter", tr("cardQuieter"), () => step(-10)),
      button("rail-louder", tr("cardLouder"), () => step(10)),
      button("rail-mute", tr(system.muted ? "cardUnmute" : "cardMute"), () => {
        deps.sources.guess({ muted: !system.muted });
        run("endue.system.mute", { muted: !system.muted });
      }),
    ),
    has("endue.system.play-pause")
      ? actions(
          media("rail-previous", "skip-back", tr("cardPrevious"), "endue.system.previous"),
          media("rail-play", "play", tr("cardPlayPause"), "endue.system.play-pause"),
          media("rail-next", "skip-forward", tr("cardNext"), "endue.system.next"),
        )
      : null,
  ];
}

function powerCard(deps: CardDeps): Child[] {
  const { tr, has, run, button, actions } = card(deps);
  const system = deps.sources.facts().system;
  if (!system) return [];
  const { battery, charge, charging, minutesLeft } = system.power;
  const { wifi, bluetooth } = system;
  const connected = bluetooth?.devices?.filter((d) => d.connected).map((d) => d.name) ?? [];
  const toggle = (key: string, on: boolean, id: string, words: [CopyKey, CopyKey]) =>
    has(id) ? button(key, tr(on ? words[1] : words[0]), () => run(id, { on: !on })) : null;
  return [
    battery && charge !== undefined
      ? row(
          text(tr("tileBattery")),
          muted(
            [
              `${charge}%`,
              charging
                ? tr("tileCharging")
                : minutesLeft !== undefined
                  ? tr("tileBatteryLeft", { h: Math.floor(minutesLeft / 60), m: minutesLeft % 60 })
                  : "",
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        )
      : null,
    wifi
      ? row(
          text(tr("tileWifi")),
          muted(wifi.on ? (wifi.network ?? tr("tileWifiNone")) : tr("off")),
          toggle("rail-wifi", wifi.on, "endue.system.wifi", ["cardWifiOn", "cardWifiOff"]),
        )
      : null,
    bluetooth
      ? row(
          text(tr("cardBluetooth")),
          muted(bluetooth.on ? connected.join(", ") || tr("on") : tr("off")),
          toggle("rail-bluetooth", bluetooth.on, "endue.system.bluetooth", [
            "cardBluetoothOn",
            "cardBluetoothOff",
          ]),
        )
      : null,
    actions(
      has("endue.system.appearance")
        ? button(
            "rail-appearance",
            tr(system.appearance === "dark" ? "cardLight" : "cardDark"),
            () =>
              run("endue.system.appearance", {
                appearance: system.appearance === "dark" ? "light" : "dark",
              }),
          )
        : null,
      has("endue.system.open")
        ? button("rail-system", tr("cardSystem"), () => run("endue.system.open"))
        : null,
    ),
  ];
}

function arrangeCard(ctx: ShellCtx, s: DeskState): Child[] {
  return arrangeActions(ctx, s).flatMap((action) => [
    action.apart ? rule() : null,
    h(
      "button",
      {
        class: "menu-item arrange-item",
        type: "button",
        "data-arrange": action.key,
        "aria-disabled": String(action.disabled),
        "aria-keyshortcuts": action.combo,
        onClick: () => {
          if (action.disabled) return;
          ctx.store.set({ popover: null });
          runArrange(ctx, action.command);
        },
      },
      arrangeIcon(action.key, 16),
      text(action.label),
      action.shortcut ? muted(action.shortcut) : null,
    ),
  ]);
}

/** What the card of tile `id` holds now. */
export function cardOf(deps: CardDeps, id: RailId, s: DeskState): Child[] {
  switch (id) {
    case "clock":
      return clockCard(deps, s);
    case "timer":
      return timerCard(deps);
    case "progress":
      return progressCard(deps, s);
    case "sound":
      return soundCard(deps);
    case "power":
      return powerCard(deps);
    case "arrange":
      return arrangeCard(deps.ctx, s);
    default:
      return [];
  }
}
