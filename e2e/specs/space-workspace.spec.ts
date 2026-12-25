import { $, browser, expect } from "@wdio/globals";
import { shellCommand } from "../support/compositor";
import { press, shellReady, writeDataFile } from "../support/desk";
import { inWindowPage } from "../support/pages";
import { until } from "../support/windows";

const spaceId = "sp_native";
const workspace = `[data-space-workspace="${spaceId}"]`;

// The compositor can move an already drawn window into its own CEF page.
async function useWorkspace(id: string) {
  async function step(selector: string, apply: (el: WebdriverIO.Element) => Promise<void>) {
    const act = async () => {
      const element = await $(`${workspace} ${selector}`);
      if (!(await element.isExisting())) return false;
      await apply(element);
      return true;
    };
    await browser.waitUntil(async () => (await act()) || (await inWindowPage(id, act)) === true, {
      timeoutMsg: `Space window did not show ${selector}`,
    });
  }
  const action = (name: string) => step(`[data-action="${name}"]`, (el) => el.click());
  const reads = (name: string, text: string) =>
    step(`[data-action="${name}"]`, async (el) => expect(el).toHaveText(text));
  await action("documents");
  await reads("open", "Gateway notes");
  await action("open");
  await action("settings");
  await step('[name="visibility"]', (el) => el.selectByAttribute("value", "private"));
  await step('[name="member"] option[value="usr_reader"]', async (el) =>
    expect(el).toHaveText("Reader"),
  );
  await step('[name="member"]', (el) => el.selectByAttribute("value", "usr_reader"));
  await action("add-person");
  await action("save");
  await action("settings");
  await step('[data-person="usr_reader"]', async (el) =>
    expect(el).toHaveText(expect.stringContaining("Reader")),
  );
  await action("cancel");
  await action("overview");
  await action("projects");
  await reads("project-p_native", "QA · Gateway project");
  await action("overview");
  await action("lobby");
  await step('textarea[name="body"]', (el) => el.setValue("Message from CEF"));
  await step('button[type="submit"]', (el) => el.click());
  await step('[data-message="lb_native"]', async (el) => {
    await expect(el).toHaveText(expect.stringContaining("Message from CEF"));
  });
}

describe("space workspaces in the installed CEF desk", () => {
  it("reads projects and documents and posts to the member lobby through Core", async function () {
    this.timeout(120_000);
    const token = process.env.DESK_E2E_SPACE_MEMBER;
    if (!token) throw Error("The member gateway is missing.");
    await shellReady();
    const now = Math.floor(Date.now() / 1000);
    writeDataFile("account.json", {
      version: 2,
      note: "isolated test member",
      accessToken: token,
      refreshCookie: "fixture-refresh",
      issuedAt: now,
      expiresAt: now + 3600,
      profile: { displayName: "Desk fixture" },
    });
    await browser.reloadSession();
    try {
      await shellReady();
      await press(`.sidebar [data-endue-space="${spaceId}"]`);
      const view = `endue-space:${spaceId}`;
      const matches = (win: { panes: { view: string }[] }) =>
        win.panes.some((p) => p.view === view);
      const desk = await until((d) => d.windows.some(matches), "Space window opens");
      const win = desk.windows.find(matches);
      if (!win) throw Error("The space window is missing.");
      await useWorkspace(win.id);
    } finally {
      const signedOut = await shellCommand("bridge_call", {
        request: {
          id: 1,
          method: "account.signOut",
          params: { scope: { permission: "account:manage" } },
        },
      });
      expect(signedOut).toMatchObject({ ok: true, result: { state: "signed-out" } });
    }
  });
});
