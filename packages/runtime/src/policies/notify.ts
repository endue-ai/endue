/**
 * desk.notify: the status line is the echo area. ui.notified events and the runtime's own notices
 * show there as the notify settings say, and every one goes to the history (*Messages*). A notice's
 * actions are buttons beside its text: each runs its desk command and dismisses the notice, and one
 * that fails says why in a notice of its own (gesture.ts). A notice that stays until it is dismissed
 * (an error, one with actions) has a Dismiss button after them (#158). A running app's notice
 * opens what it is about (ADR 0113): a click on its text, or picking it in the history, shows the
 * app (desk.display.show) and then hands it the notice (desk.notify.open). Hosts outside the
 * page hear each notice that shows (`onShown`) and act on one as a click on it would (`activate`):
 * the OS's notifications while endue is out of sight (#306). The notification centre holds the
 * history (#307): a control right after the line opens it, as desk.notify.history does. A notice's
 * picture (ADR 0958) shows under its card while it does.
 */
import type { ApprovalChange, NotifyLevel } from "@endue-ai/bridge";
import { NOTIFY_TOOLS } from "../agent-specs";
import { type AgentSpec, CommandError, type CommandHandler } from "../commands";
import { type GestureDesk, runGesture } from "../gesture";
import {
  DEFAULT_NOTIFY,
  type Notice,
  type NoticeInput,
  type NoticePicture,
  Notifications,
  noticeText,
} from "../notify";
import { installCentre, type NotifyCentre } from "../notify-centre/install";
import type { RuntimeNotices } from "../runtime-api";
import { type DeskContext, disposer, type Installed } from "./context";
import { LANGUAGE_SETTING } from "./language";
import { type PolicyKey, policyWords } from "./words";

export interface NotifyPolicy extends Installed, RuntimeNotices {
  notifications: Notifications;
  notify(input: NoticeInput): Notice;
  /** The line the status shows when no notice does. */
  setBase(text: string): void;
}

const UNDO_APPROVAL = "desk.approvals.undo";
const LEVELS: NotifyLevel[] = ["info", "success", "warning", "error"];
const CHANGE_TITLES: Record<ApprovalChange, PolicyKey> = {
  "file-saved": "notifyFileSaved",
  "file-created": "notifyFileCreated",
  "fact-remembered": "notifyFactRemembered",
  "fact-edited": "notifyFactEdited",
  "calendar-saved": "notifyCalendarSaved",
  "reminders-saved": "notifyRemindersSaved",
};

export function installNotify(ctx: DeskContext, statusLine: HTMLElement): NotifyPolicy {
  const { hub, bridge, clock } = ctx;
  const { settings, commands } = hub;
  const say = policyWords(ctx);
  const offs = disposer();
  let base = statusLine.textContent ?? "";
  // A notice's button whose command fails says why, in a notice where that one was.
  const desk: GestureDesk = { commands, notify: (input) => notifications.push(input) };

  /** Whether a notice has an app to open: one that sent it and is running. */
  const opens = (notice: Notice) => notice.caller !== "desk" && ctx.mounted(notice.caller);
  const open = async (notice: Notice) => {
    if (!opens(notice)) return;
    if (commands.has("desk.display.show"))
      await runGesture(desk, "desk.display.show", { app: notice.caller });
    // The app's to answer, or not (an app that has no handler answers unknown_command).
    await ctx
      .request(notice.caller, "desk.notify.open", { notificationId: notice.id })
      .catch(() => {});
  };

  /** A button on the status line: a click dismisses its notice, then runs; `run` never rejects. */
  const button = (
    notice: Notice,
    label: string,
    className: string,
    run: () => Promise<unknown>,
  ) => {
    const element = statusLine.ownerDocument.createElement("button");
    element.type = "button";
    element.className = className;
    element.textContent = label;
    element.addEventListener("click", () => {
      if (notifications.current() === notice) notifications.dismiss();
      void run();
    });
    return element;
  };

  /**
   * A notice's picture, under its card: beside the line rather than in it, which clips what it
   * holds to one line. An image of its own size, which the sheet scales down.
   */
  let figure: HTMLElement | undefined;
  const show = (picture: NoticePicture | undefined) => {
    if (!picture) {
      if (figure) figure.hidden = true;
      figure?.replaceChildren();
      return;
    }
    const doc = statusLine.ownerDocument;
    figure ??= Object.assign(doc.createElement("figure"), { className: "desk-status-picture" });
    const image = doc.createElement("img");
    image.src = picture.src;
    image.alt = picture.alt;
    image.width = picture.width;
    image.height = picture.height;
    image.decoding = "async";
    figure.replaceChildren(image);
    figure.hidden = false;
    if (!figure.isConnected) statusLine.after(figure);
  };
  offs.add(() => figure?.remove());

  const render = (notice: Notice | null) => {
    statusLine.textContent = notice ? noticeText(notice) : base;
    if (notice) statusLine.dataset.level = notice.level;
    else delete statusLine.dataset.level;
    const actions = notice?.actions ?? [];
    // A running app's notice is itself a button that opens what it is about (ADR 0113).
    const opener = notice !== null && opens(notice);
    // One that stays until it is dismissed (an error, or one with actions) can be (#158).
    const stays = notice !== null && notifications.stays(notice);
    statusLine.classList.toggle("has-actions", actions.length > 0 || opener || stays);
    show(notice?.picture);
    if (!notice || (actions.length === 0 && !opener && !stays)) return;
    const said = noticeText(notice);
    // The text gives way (ellipsis, the whole of it on hover) so the buttons always show.
    const text = opener
      ? button(notice, said, "desk-status-text desk-status-open", () => open(notice))
      : statusLine.ownerDocument.createElement("span");
    if (!opener) {
      text.className = "desk-status-text";
      text.textContent = said;
    }
    text.title = said;
    statusLine.replaceChildren(text);
    for (const action of actions) {
      statusLine.append(
        button(notice, action.label, "desk-status-action", () =>
          runGesture(desk, action.command, action.args),
        ),
      );
    }
    if (stays) {
      // Its glyph is the stylesheet's, so the line's text stays the notice's own.
      const dismiss = button(notice, "", "desk-status-dismiss", async () => {});
      dismiss.title = say("notifyDismiss");
      dismiss.setAttribute("aria-label", dismiss.title);
      statusLine.append(dismiss);
    }
  };
  const notifications = new Notifications(clock, render, { say });
  offs.add(() => notifications.dispose());

  const dnd = () => notifications.settings.dnd;
  const setDnd = (on: boolean) => {
    settings.set("desk.notify.dnd", on);
    return on;
  };
  const toggleDnd = () => setDnd(!dnd());
  // The centre's control goes beside the line on its page; a line on no page (a test's) has none.
  const centre: NotifyCentre | undefined = statusLine.parentElement
    ? installCentre(statusLine, {
        notifications,
        language: () => ctx.language?.() ?? "en",
        now: () => Date.now(),
        appName: (id) => hub.apps.find((p) => p.id === id)?.manifest?.name ?? id,
        dnd,
        toggleDnd,
        opens,
        open,
        act: (notice, action) => {
          if (notifications.current() === notice) notifications.dismiss();
          return runGesture(desk, action.command, action.args);
        },
      })
    : undefined;
  if (centre) offs.add(centre.dispose);

  const configure = () =>
    notifications.configure({
      durations: Object.fromEntries(
        LEVELS.map((level) => [
          level,
          settings.get(`desk.notify.${level}-ms`, DEFAULT_NOTIFY.durations[level]),
        ]),
      ) as Record<NotifyLevel, number>,
      dnd: settings.get("desk.notify.dnd", DEFAULT_NOTIFY.dnd),
      dndAllows: settings.get("desk.notify.dnd-allows", DEFAULT_NOTIFY.dndAllows),
      history: settings.get("desk.notify.history", DEFAULT_NOTIFY.history),
    });
  configure();
  offs.add(
    settings.onChange((keys) => keys.some((k) => k.startsWith("desk.notify.")) && configure()),
  );
  // The centre's switch follows do not disturb, and its words the desk's language.
  offs.add(
    settings.onChange((keys) => {
      if (keys.some((k) => k.startsWith("desk.notify.") || k === LANGUAGE_SETTING))
        centre?.refresh();
    }),
  );

  offs.add(
    bridge.onEvent((event) => {
      if (event.event === "perm.approval.done" && event.data.ok && event.data.undoable) {
        const { approvalId, change, path } = event.data;
        notifications.push({
          caller: "desk",
          title: say(CHANGE_TITLES[change ?? "file-saved"]),
          level: "success",
          ...(path ? { body: path } : {}),
          actions: [{ label: say("undo"), command: UNDO_APPROVAL, args: { approvalId } }],
        });
        return;
      }
      if (event.event !== "ui.notified") return;
      const { notificationId, caller, title, body, level, action } = event.data;
      notifications.push({
        id: notificationId,
        caller,
        title,
        level,
        ...(body ? { body } : {}),
        // The core let through only the app's own command; pressing it runs it as the person
        // (ADR 0470): Undo of a change an agent made.
        ...(action ? { actions: [{ ...action }] } : {}),
      });
    }),
  );

  offs.add(
    commands.define(UNDO_APPROVAL, {
      title: () => say("notifyUndoChange"),
      owner: "desk",
      run: (args, { caller }) => {
        const approvalId = (args as { approvalId?: unknown } | undefined)?.approvalId;
        if ((caller && caller !== "desk") || typeof approvalId !== "string")
          throw new Error("Use Undo on the change notice");
        return bridge.call("perm.undoApproval", {
          approvalId,
          scope: { permission: "perm:manage" },
        });
      },
    }),
  );

  const define = (
    id: string,
    title: PolicyKey,
    run: CommandHandler,
    keywords: string[],
    agent: AgentSpec,
  ) =>
    offs.add(
      commands.define(id, {
        title: () => say(title),
        keywords: ["notifications", ...keywords],
        owner: "desk.notify",
        run,
        agent,
      }),
    );
  define(
    "desk.notify.dismiss",
    "notifyDismissCommand",
    (args, { caller }) => {
      const id = (args as { id?: string } | undefined)?.id;
      if (id !== undefined) return { dismissed: notifications.dismiss(id) };
      if (caller?.startsWith("agent:"))
        throw new CommandError("failed", "Give the notification ID");
      notifications.dismiss();
    },
    [],
    NOTIFY_TOOLS.dismiss,
  );
  define(
    "desk.notify.dnd",
    "notifyDnd",
    (args, { caller }) => {
      const on = (args as { on?: boolean } | undefined)?.on;
      if (typeof on === "boolean") return setDnd(on);
      if (caller?.startsWith("agent:")) throw new CommandError("failed", "Set on to true or false");
      return toggleDnd();
    },
    ["do not disturb", "focus", "quiet"],
    NOTIFY_TOOLS.dnd,
  );
  define(
    "desk.notify.history",
    "notifyHistory",
    (args, { caller }) => {
      const notices = notifications.history();
      if (caller?.startsWith("agent:"))
        return notices.map(({ actions: _actions, ...notice }) => notice);
      if ((args as { show?: boolean } | undefined)?.show !== false) centre?.toggle();
      return notices;
    },
    ["messages", "history", "notification centre"],
    NOTIFY_TOOLS.history,
  );
  define(
    "desk.notify.clear",
    "notifyClear",
    () => notifications.clear(),
    ["history"],
    NOTIFY_TOOLS.clear,
  );

  const activate = async (id: string, action: boolean) => {
    const notice = notifications.history().find((n) => n.id === id);
    if (!notice) return;
    if (notifications.current() === notice) notifications.dismiss();
    const first = notice.actions?.[0];
    if (action && first) await runGesture(desk, first.command, first.args);
    else await open(notice);
  };

  return {
    notifications,
    notify: (input) => notifications.push(input),
    onShown: (listener) =>
      notifications.onPush((notice) => {
        if (!notice.held) listener(notice);
      }),
    onPushed: (listener) => notifications.onPush(listener),
    activate,
    unread: () => notifications.unread(),
    onChange: (listener) => notifications.onChange(listener),
    setBase: (text) => {
      base = text;
      if (!notifications.current()) render(null);
    },
    dispose: offs.dispose,
  };
}
