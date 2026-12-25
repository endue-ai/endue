// A command that comes while the app starts waits for the kept drafts: a message written before they
// were read was saved in their place.
import { expect, it } from "vitest";
import type { TestHost } from "../../../packages/app-sdk/src/testing/index";
import { newDraft } from "../ui/compose.js";
import { mount } from "./harness";

it("a message a command writes as the app starts joins the drafts kept before", async () => {
  const kept = { ...newDraft({ subject: "Kept", body: "from last week" }), id: "kept" };
  const store: Record<string, unknown> = { drafts: [kept] };
  let answer: Promise<unknown> | undefined;
  const { app, settle } = await mount({
    store,
    handlers: {
      "store.get": async ({ key }) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return key in store ? { value: store[key] } : {};
      },
    },
    early: (host: TestHost) => {
      answer = host.command("endue.mail.compose", { to: "sora@example.com", subject: "Lunch" });
    },
  });
  await answer;
  app.writing.close();
  await settle();
  const subjects = (store.drafts as Array<{ subject: string }>).map((d) => d.subject);
  expect(subjects).toEqual(["Kept", "Lunch"]);
});
