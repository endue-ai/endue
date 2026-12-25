// Why a proposal, or the Undo of a pack, did not go through (ADR 0932): the brain's own sentence as it
// is, the kind's words for an error of the system, in the desk's language, and each reason once.
import {
  BridgeCallError,
  type BridgeClient,
  type ErrorCode,
  type Language,
} from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { NoticeInput } from "../notify";
import { TurnFailed } from "./asker";
import type { Card } from "./card";
import { takeBack } from "./pack-undo";
import { createProposals, type ProposalKind } from "./pipeline";

const nothing = async () => {};
const refused = (method: string, code: ErrorCode, message: string) =>
  new BridgeCallError(method as "app.list", { code, message });

/** A kind that takes any answer; `apply` saves it, or fails as told. */
const view = (apply: () => Promise<never>): ProposalKind => ({
  kind: "view",
  noun: "view",
  guide: "",
  context: async () => ({}) as never,
  tool: () => ({ name: "propose_view", description: "", inputSchema: {} }) as never,
  compact: () => ({}),
  check: async (value) => ({ value }),
  preview: async () => ({ choice: "apply" }),
  apply,
  dismiss: nothing,
  undo: nothing,
});

/** What is said when the brain, or the saving of what it made, fails with `error`. */
async function failing(error: Error, at: "ask" | "save", language: Language = "en") {
  const notices: NoticeInput[] = [];
  const said: string[] = [];
  const fail = async () => {
    throw error;
  };
  const proposals = createProposals({
    asker: { ask: at === "ask" ? fail : async () => ({ value: {}, text: "" }) },
    kinds: [view(fail)],
    notify: (input) => void notices.push(input),
    eris: { say: (text) => void said.push(text), setState: () => {} },
    language: () => language,
  });
  const outcome = await proposals.propose("view", "my issues as a board");
  return { outcome, notices, said };
}

describe("why a proposal failed", () => {
  it("is the brain's own sentence, which Eris says too", async () => {
    const why = "Your credits ran out.";
    const { outcome, notices, said } = await failing(new TurnFailed(why), "ask");
    expect(outcome).toEqual({ status: "failed", problems: [why] });
    expect(notices).toEqual([
      { caller: "desk", title: "Eris could not make that view", body: why, level: "error" },
    ]);
    expect(said).toEqual([why]);
  });

  it("is said in the desk's words when the system answered with a code", async () => {
    const lost = refused("brain.ask", "timeout", "no answer in 30000 ms");
    const { notices, said } = await failing(lost, "ask", "ko");
    expect(notices[0]?.body).toMatch(/^[^A-Za-z]+\.$/u);
    expect(said).toEqual([notices[0]?.body]);
  });

  it("names what the disk said when it could not be saved, and Eris only that it was not", async () => {
    const full = refused("view.save", "io_error", "ENOSPC: no space left on device");
    const { notices, said } = await failing(full, "save");
    expect(notices[0]).toMatchObject({
      title: "Eris could not save that view",
      body: "The disk is full. Free some space, then try again.",
    });
    expect(said).toEqual(["I couldn't save that view."]);
  });
});

describe("what the Undo of a pack could not take back", () => {
  it("says each reason once, however many steps it stopped", async () => {
    const notices: NoticeInput[] = [];
    const bridge = {
      call: async (method: string) => {
        throw refused(method, "permission_denied", "no grant covers app:manage");
      },
    } as unknown as BridgeClient;
    await takeBack(
      {
        bridge,
        commands: { run: nothing },
        card: { close: () => {} } as Card,
        notify: (input) => void notices.push(input),
      },
      {
        pack: "desk.pack-github",
        title: "GitHub",
        installed: true,
        before: { on: ["endue.notes"] },
        after: ["desk.pack-github", "desk.github"],
      },
    );
    expect(notices).toEqual([
      {
        caller: "desk",
        title: "Could not take back all of the GitHub pack",
        body: "Permission to do this has not been given. Allow it in Permissions, then try again.",
        level: "error",
      },
    ]);
  });
});
