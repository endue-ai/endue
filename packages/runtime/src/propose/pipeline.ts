/**
 * Eris proposes desk data from a sentence (ADR 0073). The pipeline asks the brain for a value of a
 * kind's schema, with the sentence and what the desk has (the kind's context); checks the answer and
 * asks once more with what was wrong; previews it; and applies it when the person says so, keeping
 * what it applied so it can be undone. A kind says what differs: its schema, context, check, preview,
 * apply and undo. Views are universal views (`universal.ts`, ADR 0102), shown drafting at once and
 * previewed in desk.universal; item views stay as `item-view` (`view.ts`); profiles (`profile.ts`)
 * and key bindings (`keys.ts`) follow, previewed on the runtime's own card (`card.ts`).
 */
import { failureNotice } from "@endue-ai/ui";
import type { Speaks } from "../i18n/messages";
import type { NoticeInput } from "../notify";
import type { Asker, AskTool } from "./asker";
import { type ProposeWords, proposeWords } from "./copy";
import type { ProposalKindName } from "./talk";

export interface Request {
  /** What the person said. */
  text: string;
  /** What they asked to change since, oldest first. */
  corrections: string[];
  /** The proposal they asked to change. */
  previous?: unknown;
}

/** The person's answer to a preview. */
export type Choice =
  | { choice: "apply" }
  | { choice: "retry"; correction?: string }
  | { choice: "discard" };

/** What apply did, for the notice and for undo. */
export interface Applied {
  id: string;
  /** What the person calls it. */
  title: string;
  /** Where it went: `~/.desk/views/eris.x.yaml`. */
  where: string;
  /** Eris's line once it is applied, when the kind says it its own way. */
  line?: string;
  /** What undo puts back (the profile in force before, the person's keys). */
  before?: unknown;
}

export interface ProposalKind<T = unknown> {
  readonly kind: ProposalKindName;
  /** What the brain is told one is called: "view". */
  readonly noun: string;
  /** What the brain is told about the kind beside its schema. */
  readonly guide: string;
  /** The tool brain.ask answers through. */
  tool(): AskTool;
  /** The tool's schema without annotations: a retry repeats it when the brain gave no call it allows. */
  compact(): Record<string, unknown>;
  /** What the desk has that the brain may use for this request; never the person's items themselves. */
  context(request: Request): Promise<unknown>;
  /** Fill in the desk's part and check the answer: the value, or each problem as `<pointer>: <what>`. */
  check(answer: unknown, request: Request): Promise<{ value: T } | { problems: string[] }>;
  /**
   * Show at once that Eris is making it, before the brain answers, where the preview will be: the
   * person sees the sentence taken. A kind without it shows nothing until the preview.
   */
  drafting?(request: Request): Promise<void>;
  /** Show it and wait for the person. */
  preview(value: T, request: Request): Promise<Choice>;
  /** Take a preview away (the pipeline gave up after Try again). */
  dismiss(): Promise<void>;
  apply(value: T, request: Request): Promise<Applied>;
  undo(applied: Applied): Promise<void>;
}

/** Eris's side: one line of soul text, and her pose while she works. */
export interface Eris {
  say(text: string): void;
  setState(state: "thinking" | "idle"): void;
}

export type Outcome =
  | { status: "applied"; kind: string; id: string }
  | { status: "discarded" }
  | { status: "failed"; problems: string[] }
  | { status: "busy" };

/** `language` is the desk's, for why a proposal failed. */
export interface ProposalsOptions extends Speaks {
  asker: Asker;
  /** Each with its own value type: a kind's methods take it bivariantly. */
  kinds: ProposalKind[];
  notify(input: NoticeInput): void;
  eris?: Eris;
  /** The desk's words (in English without them). */
  say?: ProposeWords;
}

export interface Proposals {
  propose(kind: string, text: string): Promise<Outcome>;
  /** Take back the last thing applied, or the one with `id`; only this session's. */
  undo(args?: { kind?: string; id?: string }): Promise<{ kind: string; id: string }>;
}

/** Problems a retry repeats to the brain, and a notice names. */
const SHOWN = 6;

export function createProposals(options: ProposalsOptions): Proposals {
  const kinds = new Map<string, ProposalKind>(options.kinds.map((kind) => [kind.kind, kind]));
  const applied: Array<{ kind: string; done: Applied }> = [];
  const { eris, say = proposeWords() } = options;
  let drafting = false;
  const notify = (title: string, level: NoticeInput["level"], body?: string) =>
    options.notify({ caller: "desk", title, level, ...(body ? { body } : {}) });
  const kindOf = (name: string) => {
    const kind = kinds.get(name);
    if (!kind) throw new Error(`desk.propose: no kind ${name} (kinds: ${[...kinds.keys()]})`);
    return kind;
  };

  /** Ask, check, and ask once more with what was wrong. */
  const draft = async <T>(kind: ProposalKind<T>, request: Request) => {
    const context = await kind.context(request);
    let problems: string[] = [];
    // The core says no more than that the brain gave no call the tool's schema allows.
    let schema: Record<string, unknown> | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const [said, repeated] = [problems, schema];
      const tool = kind.tool();
      const answer = await options.asker.ask({
        prompt: (budget) => promptFor(kind, request, context, said, budget, repeated),
        tool,
      });
      if (answer.value === undefined) {
        problems = [
          `/: the answer was not a call of ${tool.name} with arguments its schema allows`,
        ];
        schema = kind.compact();
        continue;
      }
      schema = undefined;
      const checked = await kind.check(answer.value, request);
      if ("value" in checked) return checked;
      problems = checked.problems;
    }
    return { problems };
  };

  const failed = (title: string, problems: string[], line: string) => {
    notify(title, "error", problems.slice(0, SHOWN).join("; "));
    eris?.say(line);
    return { status: "failed" as const, problems };
  };

  return {
    async propose(name, text) {
      const kind = kindOf(name);
      if (drafting) {
        notify(say("busy"), "info");
        return { status: "busy" };
      }
      const request: Request = { text, corrections: [] };
      let shown = false;
      for (;;) {
        eris?.setState("thinking");
        if (kind.drafting) {
          shown = true;
          void kind.drafting(request).catch(() => {});
        }
        drafting = true;
        let drafted: { value: unknown } | { problems: string[] };
        try {
          drafted = await draft(kind, request);
        } catch (error) {
          // The brain could not answer: say its own sentence, or the kind's.
          if (shown) await kind.dismiss().catch(() => {});
          const why = failureNotice(error, options.language?.());
          return failed(say(`${kind.kind}NotMade`), [why], why);
        } finally {
          drafting = false;
        }
        if (!("value" in drafted)) {
          if (shown) await kind.dismiss().catch(() => {});
          const line = say(`${kind.kind}Unclear`);
          return failed(say(`${kind.kind}NotMade`), drafted.problems, line);
        }
        const choice = await kind.preview(drafted.value, request);
        shown = true;
        if (choice.choice === "retry") {
          if (choice.correction) request.corrections.push(choice.correction);
          request.previous = drafted.value;
          continue;
        }
        if (choice.choice !== "apply") {
          eris?.setState("idle");
          return { status: "discarded" };
        }
        let done: Applied;
        try {
          done = await kind.apply(drafted.value, request);
        } catch (error) {
          await kind.dismiss().catch(() => {});
          const why = failureNotice(error, options.language?.());
          return failed(say(`${kind.kind}NotSaved`), [why], say(`${kind.kind}NotSavedLine`));
        }
        applied.push({ kind: kind.kind, done });
        notify(say("made", { title: done.title }), "success", done.where);
        eris?.say(done.line ?? say("viewMadeLine", { title: done.title }));
        return { status: "applied", kind: kind.kind, id: done.id };
      }
    },

    async undo(args = {}) {
      const at =
        args.id === undefined
          ? applied.length - 1
          : applied.findIndex(
              ({ kind, done }) => done.id === args.id && (!args.kind || kind === args.kind),
            );
      const found = applied[at];
      if (!found) throw new Error("Nothing Eris made is left to undo.");
      await kindOf(found.kind).undo(found.done);
      applied.splice(at, 1);
      const { title, where } = found.done;
      notify(say("removed", { title }), "info", where);
      eris?.say(say("removedLine", { title }));
      return { kind: found.kind, id: found.done.id };
    },
  };
}

/**
 * The question for the brain in at most `budget` characters: the sentence, the corrections, the
 * kind's guide, what the desk has, the last proposal, what was wrong with the last answer and, after
 * an answer that was no call the tool allows, the tool's schema. When it would not fit, the last
 * proposal goes first, then the context.
 */
export function promptFor(
  kind: Pick<ProposalKind, "noun" | "guide">,
  request: Request,
  context: unknown,
  problems: string[],
  budget: number,
  schema?: Record<string, unknown>,
): string {
  const head = [
    `Make a desk ${kind.noun} from what the person said: “${request.text}”.`,
    ...(request.corrections.length
      ? [
          `Then they asked for changes, in order: ${request.corrections.map((c) => `“${c}”`).join(", ")}.`,
        ]
      : []),
    kind.guide,
  ];
  const tail = [
    ...(problems.length
      ? [
          `Your last answer was not valid: ${problems.slice(0, SHOWN).join("; ")}. Answer again with these fixed.`,
        ]
      : []),
    ...(schema ? [`The arguments must match this JSON Schema: ${JSON.stringify(schema)}`] : []),
  ];
  const optional = [
    `The desk: ${JSON.stringify(context)}`,
    ...(request.previous === undefined
      ? []
      : [`Your last proposal: ${JSON.stringify(request.previous)}`]),
  ];
  for (let keep = optional.length; keep >= 0; keep--) {
    const text = [...head, ...optional.slice(0, keep), ...tail].join("\n\n");
    if (text.length <= budget) return text;
  }
  return [...head, ...tail].join("\n\n").slice(0, budget);
}
