// A pack that needs a later endue than this desk is not proposed (#1940, ADR 0910): no card, nothing
// installed, and a notice that says which endue it needs and where to look, in the desk's language.
import {
  BridgeClient,
  browserStub,
  LANGUAGES,
  type Language,
  type MarketListing,
} from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { NoticeInput } from "../notify";
import type { Card } from "./card";
import { proposePack } from "./pack";

const LISTING: MarketListing = {
  market: "https://example.test/packs/index.json",
  verified: true,
  state: "available",
  added: [],
  needs: "0.7.0",
  entry: {
    id: "acme.pack-github",
    kind: "pack",
    name: "GitHub",
    version: "0.1.0",
    publisher: "acme",
    license: "Apache-2.0",
    tags: ["github"],
    url: "https://example.test/github.desk-app",
    sha256: "0".repeat(64),
    size: 10,
  },
};

/** What proposing "github" says on a desk that speaks `language`; one that has none speaks English. */
async function notices(language?: Language): Promise<NoticeInput[]> {
  const said: NoticeInput[] = [];
  const bridge = new BridgeClient(
    browserStub({
      "app.list": () => ({ apps: [] }),
      "market.list": () => ({ entries: [structuredClone(LISTING)], problems: [] }),
      "app.install": () => {
        throw new Error("installed");
      },
    }),
  );
  const card = {
    preview: () => {
      throw new Error("proposed");
    },
  } as unknown as Card;
  const deps = {
    bridge,
    card,
    commands: { run: async () => ({}) },
    notify: (notice: NoticeInput) => said.push(notice),
    ...(language && { language: () => language }),
  };
  expect(await proposePack(deps, "github")).toEqual({ status: "none" });
  return said;
}

describe("a pack that needs a later endue", () => {
  it.each([
    [undefined, "The GitHub pack needs endue 0.7.0 or later"],
    ["en", "The GitHub pack needs endue 0.7.0 or later"],
    ["ko", "GitHub 팩을 쓰려면 endue 0.7.0 이상이 필요합니다"],
  ] as const)("is not proposed, and the notice says which (%s)", async (language, title) => {
    expect(await notices(language)).toMatchObject([{ caller: "desk", title, level: "info" }]);
  });

  it("says so in each language of the desk, with the pack's name and the version", async () => {
    const said = await Promise.all(LANGUAGES.map(async (language) => (await notices(language))[0]));
    for (const notice of said) {
      expect(notice?.title).toContain("GitHub");
      expect(notice?.title).toContain("endue 0.7.0");
      expect(`${notice?.title}${notice?.body}`).not.toMatch(/[{}]|propose\./);
    }
    for (const part of ["title", "body"] as const) {
      expect(new Set(said.map((notice) => notice?.[part])).size).toBe(LANGUAGES.length);
    }
  });
});
