// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { sampleAgentId } from "../../bridge/studio-fixtures";
import { loadEndue } from "../../system/endue";
import { endueAgentBody } from "./agent";
import { settle, testDesk } from "./test-desk";

const MISO = sampleAgentId(1);
const PIP = sampleAgentId(2);
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
});

async function mounted(id = MISO, before?: (desk: ReturnType<typeof testDesk>) => void) {
  const desk = testDesk("en");
  desk.signIn();
  before?.(desk);
  await loadEndue(desk.ctx);
  const { el, off } = endueAgentBody(desk.ctx, id);
  if (off) offs.push(off);
  document.body.append(el);
  await settle();
  await settle();
  return { ...desk, el, side: desk.studio.side };
}

const press = (el: ParentNode | null | undefined, selector: string) => {
  const button = el?.querySelector<HTMLButtonElement>(selector);
  if (!button) throw new Error(`nothing to press at ${selector}`);
  button.click();
};
const texts = (el: ParentNode | null | undefined, selector: string) =>
  [...(el?.querySelectorAll(selector) ?? [])].map((n) => n.textContent);
const titles = (el: HTMLElement, section: string) =>
  texts(el, `[data-section="${section}"] [data-conversation] .thread-side-title`);
const reads = (side: { reads: string[] }) => side.reads.filter((r) => r.startsWith("section:"));

describe("an endue agent's side, as endue.ai's sidebar (ADR 0741)", () => {
  it("the_chat_tab_reads_endue_ais_sections", async () => {
    const { el, side } = await mounted();
    expect(texts(el, "[data-side-tab]")).toEqual(["Chat", "Channels", "Resources"]);
    expect(texts(el, "[data-panel] .thread-side-title")).toEqual(["Routines", "Outputs"]);
    expect(reads(side)).toEqual(["section:running", "section:pinned", "section:recent"]);
    expect(titles(el, "running")).toEqual(["Move Friday's dentist"]);
    expect(titles(el, "pinned")).toEqual(["Trip to Lisbon"]);
    // Recent is the person's own chats: not the pinned one, nor what came in from outside.
    expect(titles(el, "recent")).toEqual(["Move Friday's dentist", "Sort this week's mail"]);
    // The archive is folded, and read only when it unfolds.
    expect(titles(el, "archived")).toEqual([]);
    press(el, "[data-action=fold-archive]");
    await settle();
    expect(reads(side)).toContain("section:archived");
    expect(titles(el, "archived")).toEqual(["Old invoices"]);
    expect(el.querySelector("[data-count=archived]")?.textContent).toBe("1");
  });

  it("the_channels_tab_groups_what_came_in_from_outside", async () => {
    const { el, side } = await mounted();
    expect(reads(side)).not.toContain("section:channel");
    press(el, "[data-side-tab=channels]");
    await settle();
    expect(reads(side).filter((r) => /channel|live|api|mcp/.test(r))).toEqual([
      "section:channel",
      "section:live",
      "section:api",
      "section:mcp",
    ]);
    expect(texts(el, "[data-section=channel-slack] .thread-side-heading")).toEqual(["Slack"]);
    expect(titles(el, "channel-slack")).toEqual(["#sales"]);
    expect(titles(el, "live")).toEqual(["Visitor from Lisbon"]);
    expect(titles(el, "mcp")).toEqual(["From an editor"]);
    expect(el.querySelector("[data-section=api]")).toBeNull();
    // A conversation from outside opens in the thread like any other.
    press(el, "[data-section=live] [data-conversation=cnv_other4]");
    await settle();
    expect(el.querySelector("[data-conversation=cnv_other4]")?.getAttribute("aria-current")).toBe(
      "true",
    );

    const empty = await mounted(PIP);
    press(empty.el, "[data-side-tab=channels]");
    await settle();
    expect(empty.el.querySelector(".thread-side [data-none]")?.textContent).toContain(
      "No outside conversations yet.",
    );
  });

  it("the_resources_tab_lists_connectors_and_devices", async () => {
    const { el, store } = await mounted();
    press(el, "[data-side-tab=resources]");
    const facets = store.get().endue.facets[MISO];
    if (facets?.state !== "ready") throw new Error("the facets were not read");
    const { connectors, devices } = facets.value;
    expect(el.querySelectorAll("[data-section=connectors] [data-resource]").length).toBe(
      connectors.length,
    );
    expect(el.querySelectorAll("[data-section=devices] [data-resource]").length).toBe(
      devices.length,
    );
    press(el, "[data-action=open-studio-resources]");
    await settle();
    expect(el.dataset.tab).toBe("studio");
  });

  it("a_topic_is_named_in_the_side", async () => {
    const { el, side } = await mounted();
    press(el, "[data-action=add-topic]");
    const field = el.querySelector<HTMLInputElement>("[data-key=topic-name]");
    if (!field) throw new Error("no topic field");
    field.value = "Launch";
    field.dispatchEvent(new Event("input"));
    side.failing["studio.topics.create"] = "endue AI did not answer";
    press(el, "[data-action=create-topic]");
    await settle();
    const unmade = el.querySelector("[data-form=topic] [role=alert]");
    expect(unmade?.querySelector(".desk-error-title")?.textContent).toBe(
      "Could not make the topic. The service had a problem of its own. Try again in a while.",
    );
    // What endue AI answered is one press away.
    expect(unmade?.querySelector("details pre")?.textContent).toContain("endue AI did not answer");
    delete side.failing["studio.topics.create"];
    press(el, "[data-action=create-topic]");
    await settle();
    await settle();
    expect(el.querySelector("[data-form=topic]")).toBeNull();
    expect(side.topics[MISO]?.[0]?.name).toBe("Launch");
    expect(texts(el, ".thread-topic .thread-side-title")).toContain("# Launch");
    const made = side.topics[MISO]?.[0]?.id ?? "";
    expect(
      el.querySelector(`[data-topic=${made}] .thread-topic`)?.getAttribute("aria-expanded"),
    ).toBe("true");
  });

  it("a_row_is_pinned_and_put_away_from_its_menu", async () => {
    const { el, side } = await mounted();
    const menu = (section: string, id: string) =>
      press(el, `[data-section=${section}] [data-key=${section}-row-menu-${id}]`);
    menu("recent", "cnv_sample4");
    expect(texts(el, ".thread-row-menu [role=menuitem]")).toEqual(["Pin", "Archive"]);
    press(el, "[data-action=row-pin]");
    await settle();
    expect(titles(el, "pinned")).toEqual(["Sort this week's mail", "Trip to Lisbon"]);
    expect(titles(el, "recent")).toEqual(["Move Friday's dentist"]);
    menu("pinned", "cnv_sample4");
    expect(texts(el, ".thread-row-menu [role=menuitem]")).toEqual(["Unpin", "Archive"]);
    press(el, "[data-action=row-archive]");
    await settle();
    expect(titles(el, "pinned")).toEqual(["Trip to Lisbon"]);
    press(el, "[data-action=fold-archive]");
    await settle();
    expect(titles(el, "archived")).toEqual(["Sort this week's mail", "Old invoices"]);
    // What could not change says so.
    side.failing["studio.conversations.update"] = "endue AI did not answer";
    menu("archived", "cnv_other2");
    expect(texts(el, ".thread-row-menu [role=menuitem]")).toEqual(["Unarchive"]);
    press(el, "[data-action=row-archive]");
    await settle();
    expect(el.querySelector(".thread-side > [role=alert] .desk-error-title")?.textContent).toBe(
      "Could not change it. The service had a problem of its own. Try again in a while.",
    );
  });

  it("needs_you_holds_what_waits_and_the_failed_routines", async () => {
    const { el } = await mounted(MISO, ({ studio }) => {
      const mail = studio.conversations.find((c) => c.id === "cnv_sample4");
      if (mail) mail.awaitingInput = true;
      const brief = studio.side.routines[MISO]?.[0];
      if (brief) brief.lastRunStatus = "failed";
    });
    expect(el.querySelector("[data-failing=routines]")?.textContent).toBe("1 failed");
    expect(titles(el, "inbox")).toEqual(["Sort this week's mail"]);
    expect(texts(el, "[data-failing-routine] .thread-side-title")).toEqual(["Morning brief"]);
    // What waits stands in "Needs you" alone.
    expect(titles(el, "recent")).toEqual(["Move Friday's dentist"]);
    press(el, "[data-failing-routine] button");
    expect(el.querySelector<HTMLElement>(".thread-panel")?.hidden).toBe(false);
  });
});
