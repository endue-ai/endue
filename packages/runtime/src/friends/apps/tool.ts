/**
 * Eris's tools to share an app she made with a friend, and to stop it (ADR 0964): `desk.eris.app.share`
 * and `desk.eris.app.unshare`. The brain reads who and which app; the desk asks the person, sends it
 * and tells what comes of it (`lend.ts`, `together.ts`).
 */
import type { AgentSpec } from "../../commands";
import { appOf } from "../../instances";
import { plainly } from "../asker";
import { friendOf, TOOL_MS } from "../tool";
import type { Joined } from "./joined";
import type { Lend, Lent } from "./lend";
import type { Together } from "./together";

export const SHARE = "desk.eris.app.share";
export const UNSHARE = "desk.eris.app.unshare";

export const SHARE_TOOL: AgentSpec = {
  description: `Use an app Eris made together with a friend of the person's whose Eris is connected with this one: "장보기 목록 앱 만들어서 민지랑 같이 쓰게 해 줘", "share this list with Sam". To make one for it, call desk.eris.app.make first, then this at once with the app it answered; do not ask the person yourself: the desk asks whether it may be sent. The friend's desk opens it without installing anything, and from then on what either changes shows on both. Only apps that keep their own data are shared: none that reaches the calendar, files or sites. It answers { sent, say }: say "say" word for word and nothing else. The desk tells the person itself when the friend opened it. noFriend means that nobody connected has that name; friends are the names there are.`,
  args: {
    type: "object",
    properties: {
      app: { type: "string", maxLength: 128, description: "The app's id, or its name." },
      friend: { type: "string", maxLength: 60, description: "The friend's name, as said." },
      keeps: {
        type: "string",
        maxLength: 20,
        description:
          "What it keeps, as one or two words in the person's language, for the question: 목록, the list.",
      },
    },
    required: ["app", "friend"],
    additionalProperties: false,
  },
};

export const UNSHARE_TOOL: AgentSpec = {
  description: `Stop using an app together with friends: "공유 멈춰", "stop sharing the shopping list". It closes on the friend's desk at once and the person keeps their own app; one a friend sent goes from this desk. Leave app out unless the person named one. It answers { stopped, say }: say "say" word for word and nothing else. which means that several are shared: ask the person which.`,
  args: {
    type: "object",
    properties: {
      app: { type: "string", maxLength: 128, description: "The app's id, or its name." },
    },
    additionalProperties: false,
  },
};

const word = (args: unknown, key: string, most = 128): string => {
  const value = ((args ?? {}) as Record<string, unknown>)[key];
  if (typeof value !== "string") return "";
  const text = value.replace(/[*_`<>[\]\s]+/gu, (mark) => (/^_+$/u.test(mark) ? mark : " "));
  return [...text.trim()].slice(0, most).join("");
};

/** The share tool, run with what the brain gave. */
export async function share(together: Together, lend: Lend, args: unknown): Promise<unknown> {
  const { ctx, link } = together.deps;
  const app = word(args, "app");
  const said = word(args, "friend", 60);
  if (!app) throw new Error("Name the app: app.");
  if (!said) throw new Error("Name the friend.");
  const status = await link.status();
  together.known(status);
  const friend = friendOf(status, said);
  if (!("id" in friend)) return { sent: false, ...friend };
  let off = () => {};
  const late = new Promise<Lent>((resolve) => {
    off = ctx.ticker.after(TOOL_MS, () => {
      lend.giveUp();
      resolve({ sent: false, why: "The person did not say whether to send it." });
    });
  });
  const lent = await Promise.race([lend.run(app, friend, word(args, "keeps", 20)), late]);
  off();
  return lent;
}

const bare = (name: string) => name.toLocaleLowerCase().replace(/[\s\-_.]+/gu, "");

/** The unshare tool; without a name, the one there is, or the one whose window is in front. */
export async function unshare(together: Together, args: unknown): Promise<unknown> {
  await together.ready();
  // As the undo of a share it gets what that one was given.
  const said = word(args, "app") || word((args as { args?: unknown } | undefined)?.args, "app");
  const all = together.list();
  if (all.length === 0)
    return { stopped: false, why: "No app is used together with a friend now." };
  const wanted = bare(said);
  const named = all.filter(
    ({ share }) => share.app === said || (wanted !== "" && bare(share.name).includes(wanted)),
  );
  const found = said ? named : all;
  const front = found.length > 1 ? inFront(together, found) : undefined;
  const [one, more] = front ? [front] : found;
  if (!one) return { stopped: false, why: `${said} is not used together with a friend.` };
  if (more)
    return { stopped: false, which: found.map(({ share }) => share.name), why: "Ask which one." };
  const { name: app, mine, with: pairs } = one.share;
  const name = pairs.map((pair) => pair.name).join(", ");
  await together.stop(one);
  const say = plainly(together.t(mine ? "app.stopped" : "app.put", { app, name }));
  together.done(say);
  return { stopped: true, say };
}

/** The one of `found` whose window has the focus. */
function inFront({ deps }: Together, found: Joined[]): Joined | undefined {
  const { focusedApp } = deps.ctx.store.get().wm;
  return found.find(({ share }) => focusedApp && appOf(focusedApp) === share.app);
}
