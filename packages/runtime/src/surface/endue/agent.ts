/**
 * An endue agent's window (ADR 0411, amending ADR 0129 and ADR 0232): the agent's conversation as
 * endue.ai composes it. A header with the agent and its Home and Studio tabs; at the side "New
 * chat", its topics and conversations, and its routines and outputs (a drawer under 720 px); on
 * Home the thread with each turn's work and the composer, which can be searched and its messages
 * pinned (ADR 0750); on Studio the board the card's back showed (ADR 0232), unchanged. The frame
 * is built once and its parts redrawn on their own, so the draft, the caret and the reading place
 * survive every change.
 */
import type { ShellCtx } from "../../shell/context";
import { h, render } from "../../shell/dom";
import {
  agentConversationPage,
  agentHome,
  agentRoutinesPage,
  ENDUE_AGENT_VIEW,
  flipCard,
  loadEndue,
  readFacets,
} from "../../system/endue";
import { openPage, type Press } from "../../system/endue-open";
import { openAgentStudio } from "../../system/endue-studio";
import type { Mounted } from "../views";
import { lineSpecs, studioBoardView } from "./board";
import { boardLines } from "./board-lines";
import { studioBoard } from "./board-model";
import { studioInspector } from "./inspect/inspector";
import { sheetControl } from "./inspect/sheet-control";
import { outputsPart } from "./inspect/sheet-view";
import { agentFront } from "./model";
import { actions, notice, type Page, readLine, text } from "./parts";
import { composer } from "./thread/composer";
import { threadConditionsPort } from "./thread/conditions-view";
import { threadControl } from "./thread/controller";
import { threadHead, threadIntro } from "./thread/head";
import { nextConversation, taken } from "./thread/opening";
import { threadPalette } from "./thread/palette";
import { rewindAsk } from "./thread/rewind";
import { seenOf, sideRows } from "./thread/side";
import { sideControl } from "./thread/side-lists";
import { sidePanel } from "./thread/side-view";
import { threadTools } from "./thread/tools";
import { messageRows, runRow } from "./thread/view";
import "./thread/thread.css";
import "./thread/side.css";

export { dotOf } from "./model";

/** How near the foot the reader must be for a new row to keep the thread at the newest. */
const STICK = 24;

export function endueAgentBody(ctx: ShellCtx, id: string): Mounted {
  const view = `${ENDUE_AGENT_VIEW}${id}`;
  const el = h("div", { class: "endue-view endue-chat", "data-endue-agent-view": id });
  const again = () => void readFacets(ctx, id, true);
  const lines = boardLines();
  const opened = new Set<string>();
  let drawer = false;
  /** Whether the person chose a conversation (or a new chat); until then the newest is shown. */
  let chosen = false;
  let expanded: string | null = null;
  const thread = ctx.bridge.studio?.thread;

  const head = h("header", { class: "thread-head" });
  const side = h("aside", { class: "thread-side", id: `thread-side-${id}` });
  const list = h("ol", { class: "thread-list", "aria-live": "off" });
  const run = h("div", { class: "thread-run" });
  const scroll = h(
    "div",
    { class: "thread-scroll" },
    h("div", { class: "thread-column" }, list, run),
  );
  const foot = h("div", { class: "thread-foot" });
  const home = h("div", { class: "thread-home", role: "tabpanel" });
  const studio = h("div", { class: "thread-studio", role: "tabpanel" });
  const panel = h("div", { class: "thread-panel", "data-side-panel": "" });
  const inspector = studioInspector(ctx, id, () => ctx.store.get().endue.flipped.includes(view));
  const frame = [
    head,
    h(
      "div",
      { class: "thread-body" },
      side,
      h("section", { class: "thread-main" }, home, panel, studio, inspector.el),
    ),
  ];

  const agentOf = () => ctx.store.get().endue.agents.find((a) => a.id === id);
  const webPage = () => {
    const conversation = control?.thread().conversationId;
    return conversation ? agentConversationPage(id, conversation) : undefined;
  };
  const open = (page: string, press?: Press) => void openPage(ctx, page, press).catch(() => {});
  const openAgent = (press?: Press) => open(agentHome(id), press);
  // The files the agent made, listed in the Outputs panel as the inspector lists them (ADR 0753).
  const sheet = ctx.bridge.studio?.edit?.sheet;
  const files =
    sheet && sheetControl(sheet, id, { kept: async () => {}, changed: () => drawPanel() });
  const input = composer(
    ctx,
    {
      send: (line, files) => {
        if (palette?.run(line)) return;
        const t = control?.thread();
        const topic = t && !t.conversationId ? t.topicId : undefined;
        const fresh = !!t && !t.conversationId;
        void control?.send(line, files, palette?.toolFor(line)).then(() => {
          if (control.failure()?.of === "send") input.giveBack(line, files);
          pin();
          if (fresh) lists?.made(topic);
        });
        pin();
      },
      stop: () => void control?.stop(),
      openWeb: (press) => {
        const page = webPage();
        if (page) open(page, press);
      },
      copyLink: () => {
        const page = webPage();
        if (page) void navigator.clipboard?.writeText(page).catch(() => undefined);
      },
    },
    // The composer's request conditions (ADR 0730): the thread's, and the devices Studio read.
    thread
      ? threadConditionsPort(
          ctx,
          id,
          () => control,
          () => input.conditionsChanged(),
        )
      : undefined,
  );
  const lists = ctx.bridge.studio?.side
    ? sideControl(
        ctx.bridge.studio.side,
        id,
        () => ctx.wall(),
        () => {
          drawSide();
          drawPanel();
        },
      )
    : undefined;
  const control = thread
    ? threadControl(ctx, id, thread, (what) => {
        drawThread(what === "messages");
        drawFoot();
      })
    : undefined;

  // Find in conversation and pinned messages (ADR 0750), over the thread.
  const kit =
    thread && control ? threadTools(ctx, thread, control, list, () => drawHead()) : undefined;
  const rewinding = thread?.rewind && control ? rewindAsk(ctx, control, input.refill) : undefined;
  // endue.ai's / palette (ADR 0752): the agent's skill commands and /rename.
  const palette = threadPalette(
    ctx,
    input.el,
    id,
    () => control?.thread().conversationId,
    () => {
      lists?.focused();
      void loadEndue(ctx);
    },
  );
  home.append(...(kit ? [kit.el] : []), scroll, ...(rewinding ? [rewinding.el] : []), foot);
  el.addEventListener("keydown", (e) => kit?.key(e));

  /** Keep the newest row in view: on open and after the person sends. */
  let stuck = true;
  const pin = () => {
    stuck = true;
    scroll.scrollTop = scroll.scrollHeight;
  };
  scroll.addEventListener("scroll", () => {
    stuck = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < STICK;
    if (scroll.scrollTop < STICK) void control?.older();
  });

  const choose = (conversationId: string | undefined, topicId?: string) => {
    chosen = true;
    drawer = false;
    lists?.show(undefined);
    lists?.menu(undefined);
    control?.select(conversationId, topicId);
    kit?.reset();
    rewinding?.reset();
    drawSide();
    drawHead();
    input.focus();
  };

  function drawHead() {
    const agent = agentOf();
    if (!agent) return;
    const toggleSide = () => {
      drawer = !drawer;
      drawHead();
    };
    const tools = (control && kit?.head()) ?? [];
    render(head, () =>
      threadHead(ctx, { id, view, agent, drawer, sideId: side.id, toggleSide, tools }),
    );
    el.dataset.drawer = drawer ? "open" : "closed";
  }

  /** The side's lists and the outputs the facets read, for the side and the panel. */
  const sideMore = () => {
    const s = ctx.store.get();
    const f = s.endue.facets[id];
    const facets = f?.state === "ready" ? f.value : undefined;
    return (
      lists && {
        lists,
        outputs: facets ? (facets.outputs ?? { count: 0 }) : undefined,
        facets,
        conversations: s.endue.conversations,
        newThread: (topicId: string) => choose(undefined, topicId),
        openWeb: openAgent,
        openStudio: () => flipCard(ctx, view, true),
        openRoutines: (routineId?: string, press?: Press) =>
          open(agentRoutinesPage(id, routineId), press),
        ...(files ? { filesPart: () => outputsPart(ctx, id, files) } : {}),
      }
    );
  };

  function drawSide() {
    const more = sideMore();
    const selected = control?.thread().conversationId;
    render(side, () => sideRows(ctx, id, { selected, choose }, more));
    side.setAttribute("aria-label", text(ctx, "threadSide"));
  }

  const intro = () => {
    const agent = agentOf();
    return agent ? threadIntro(ctx, id, agent) : null;
  };

  const rows = () => ({
    open: opened,
    toggle: (key: string) => {
      if (!opened.delete(key)) opened.add(key);
      drawThread(true);
    },
    retry: () => void control?.retry(),
    openWeb: (press?: Press) => {
      const page = webPage();
      if (page) open(page, press);
    },
    failure: control?.failure(),
    reread: () => control?.select(control.thread().conversationId),
    ...(control ? { ask: control.ask } : {}),
    ...(kit ? { pin: kit.pin } : {}),
    ...(rewinding && !control?.thread().run ? { rewind: rewinding.ask } : {}),
  });

  function drawThread(all: boolean) {
    const t = control?.thread();
    const fromFoot = scroll.scrollHeight - scroll.scrollTop;
    const wasStuck = stuck;
    if (all) {
      render(list, () =>
        !t || (!t.conversationId && !t.messages.length) ? [intro()] : messageRows(ctx, t, rows()),
      );
    }
    render(run, () => (t ? [runRow(ctx, t, rows())] : []));
    if (wasStuck) scroll.scrollTop = scroll.scrollHeight;
    else if (all) scroll.scrollTop = scroll.scrollHeight - fromFoot;
  }

  function drawFoot() {
    const s = ctx.store.get();
    const agent = agentOf();
    if (!agent) return;
    if (agent.status !== "active") {
      render(foot, () => [
        h(
          "div",
          { class: "thread-inactive" },
          h("p", {}, text(ctx, "threadInactive")),
          h(
            "button",
            {
              class: "btn btn-xs",
              type: "button",
              "data-action": "open-studio-tab",
              onClick: () => flipCard(ctx, view, true),
            },
            text(ctx, "threadOpenStudio"),
          ),
        ),
      ]);
      return;
    }
    if (!foot.contains(input.el)) foot.replaceChildren(input.el);
    const t = control?.thread();
    input.update({
      name: agentFront(s.lang, agent, s.endue.facets[id], s.endue.conversations).name,
      fresh: !t?.conversationId,
      running: !!t?.run && t.run.state !== "failed",
      blocked: s.endue.state === "offline" ? text(ctx, "threadOffline") : "",
    });
  }

  /** A Home row's list, in the thread's place. */
  function drawPanel() {
    const shown = lists?.state().panel;
    const onStudio = ctx.store.get().endue.flipped.includes(view);
    home.hidden = onStudio || !!shown;
    panel.hidden = onStudio || !shown;
    if (shown === "outputs" && files?.state().outputs.state === "idle") void files.readOutputs();
    const more = sideMore();
    render(panel, () => (shown && more ? sidePanel(ctx, more) : []));
  }

  function drawStudio() {
    const s = ctx.store.get();
    const agent = agentOf();
    if (!agent) return;
    const read = s.endue.facets[id];
    const picture = s.endue.pictures[id];
    const board = studioBoard(s.lang, agent, read, s.endue.conversations);
    const pages: Page[] = [
      ["open-studio", "editInStudio", () => void openAgentStudio(ctx, id).catch(() => undefined)],
    ];
    render(studio, () => [
      readLine(ctx, read, again),
      studioBoardView(ctx, board, {
        agentId: id,
        ...(picture ? { picture } : {}),
        expanded,
        toggle: (row) => {
          expanded = expanded === row ? null : row;
          drawStudio();
        },
        inspect: inspector.open,
      }),
      actions(ctx, "back", pages, again),
    ]);
    const drawn = studio.querySelector<HTMLElement>("[data-studio-board]");
    if (drawn) lines.attach(drawn, lineSpecs(board, expanded));
  }

  const draw = () => {
    const s = ctx.store.get();
    const agent = agentOf();
    if (!agent) {
      lines.dispose();
      render(el, () => [notice(ctx, s.endue, again)]);
      return;
    }
    if (!el.contains(head)) el.replaceChildren(...frame);
    const onStudio = s.endue.flipped.includes(view);
    el.dataset.tab = onStudio ? "studio" : "home";
    studio.hidden = !onStudio;
    const next = nextConversation(s.endue, id, chosen, control?.thread().conversationId);
    if (next?.asked && control) choose(next.id);
    else if (next && control) control.select(next.id);
    if (next?.asked) taken(ctx, id);
    drawHead();
    drawSide();
    drawThread(true);
    drawFoot();
    drawPanel();
    if (onStudio) drawStudio();
    else lines.dispose();
    inspector.draw();
    lists?.noticed(seenOf(s.endue.conversations, id));
  };
  draw();
  void readFacets(ctx, id);
  const unwatch = ctx.store.watch(
    (s) => [
      s.endue.state,
      s.endue.agents.find((a) => a.id === id),
      s.endue.facets[id],
      s.endue.pictures[id],
      s.endue.conversations,
      s.endue.flipped.includes(view),
      s.endue.asked[id],
      s.lang,
    ],
    draw,
  );
  const focused = () => lists?.focused();
  el.addEventListener("focusin", focused);
  window.addEventListener("focus", focused);
  const off = () => {
    unwatch();
    window.removeEventListener("focus", focused);
    lists?.dispose();
    lines.dispose();
    control?.dispose();
    input.dispose();
  };
  return { el, off };
}
