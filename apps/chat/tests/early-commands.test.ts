// A command that comes while the app starts waits for what it keeps: a conversation pinned before
// the pins were read was saved in their place.
import { expect, it } from "vitest";
import type { TestHost } from "../../../packages/app-sdk/src/testing/index";
import { mount } from "./harness";

const GENERAL = "acme.slack/work@C1";
const RAIDS = "acme.discord/default@G1";

it("a conversation a command pins as the app starts joins the ones pinned before", async () => {
  const store: Record<string, unknown> = { view: { layout: "columns", pinned: [GENERAL] } };
  let answer: Promise<unknown> | undefined;
  const { settle } = await mount({
    store,
    handlers: {
      "store.get": async ({ key }) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return key in store ? { value: store[key] } : {};
      },
    },
    early: (host: TestHost) => {
      answer = host.command("endue.chat.pin", { conversation: RAIDS });
    },
  });
  expect(await answer).toBe(true);
  await settle();
  expect(store.view).toMatchObject({ layout: "columns", pinned: [GENERAL, RAIDS] });
});
