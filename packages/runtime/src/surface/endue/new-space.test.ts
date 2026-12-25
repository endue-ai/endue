// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { loadEndue } from "../../system/endue";
import { viewOf } from "../views";
import { settle, testDesk } from "./test-desk";

it("keeps a rejected draft, then creates once and opens the returned space", async () => {
  const { ctx, signIn, studio, store, bridge } = testDesk();
  signIn();
  await loadEndue(ctx);
  const mounted = viewOf(ctx, "endue-new-space").mount({ surface: "w", tab: "t" });
  const name = mounted.el.querySelector<HTMLInputElement>('[name="name"]');
  expect(name).toBeTruthy();
  if (!name) throw new Error("No space form");
  const submit = () =>
    mounted.el.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
  name.value = "Native space";
  name.dispatchEvent(new Event("input"));
  const create = vi
    .spyOn(bridge.studio!, "createSpace")
    .mockRejectedValueOnce(new Error("Offline"));
  submit();
  await settle();
  expect(mounted.el.querySelector('[role="alert"]')?.textContent).toContain("Offline");
  expect(mounted.el.querySelector<HTMLInputElement>('[name="name"]')?.value).toBe("Native space");
  submit();
  submit();
  await settle();
  const made = studio.spaces.find(({ space }) => space.name === "Native space");
  expect(made).toBeDefined();
  expect(create).toHaveBeenCalledTimes(2);
  expect(store.get().endue.space).toBe(made?.space.id);
  expect(bridge.fake.opened).toEqual([]);
  mounted.off?.();
});

it("retains the draft when the person returns from creating an agent in Desk", async () => {
  const { ctx, signIn, store, studio, bridge } = testDesk();
  signIn();
  await loadEndue(ctx);
  store.set({ focused: "form" });
  const commands = {
    run: vi.fn(async (command: string) => {
      if (command === "desk.apps.open") store.set({ focused: "endue.agents" });
    }),
  };
  Object.assign(ctx.runtime, { commands });
  const mounted = viewOf(ctx, "endue-new-space").mount({ surface: "form", tab: "t" });
  const input = mounted.el.querySelector<HTMLInputElement>('[name="name"]')!;
  input.value = "With a new agent";
  input.dispatchEvent(new Event("input"));
  const create = [...mounted.el.querySelectorAll("button")].find(
    (b) => b.textContent === "Create an agent",
  );
  create?.click();
  await settle();
  expect(commands.run.mock.calls.map(([command]) => command)).toEqual([
    "desk.apps.open",
    "endue.agents.new",
  ]);
  await studio.handlers["studio.agents.create"]!(
    { name: "New colleague", role: "Writer", scope: { permission: "studio:manage" } },
    "desk",
  );
  store.set({ focused: "form" });
  await settle();
  expect(mounted.el.querySelector<HTMLInputElement>('[name="name"]')?.value).toBe(
    "With a new agent",
  );
  expect(mounted.el.querySelector("input:checked")?.parentElement?.textContent).toBe(
    "New colleague",
  );
  expect(bridge.fake.opened).toEqual([]);
  mounted.off?.();
});

it("drops a pending response and the form draft after sign-out", async () => {
  const { ctx, signIn, studio, store, bridge } = testDesk("ko");
  signIn();
  await loadEndue(ctx);
  const mounted = viewOf(ctx, "endue-new-space").mount({ surface: "form", tab: "t" });
  const session = { resolve: (_space: (typeof studio.spaces)[number]["space"]) => {} };
  vi.spyOn(bridge.studio!, "createSpace").mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        session.resolve = resolve;
      }),
  );
  const name = mounted.el.querySelector<HTMLInputElement>('[name="name"]')!;
  name.value = "Previous account";
  name.dispatchEvent(new Event("input"));
  mounted.el.querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
  await bridge.account.signOut();
  await loadEndue(ctx);
  session.resolve({ ...studio.spaces[0]!.space, id: "sp_previous" });
  await settle();
  expect(store.get().endue.spaces).toEqual([]);
  expect(store.get().endue.space).toBeNull();
  expect(mounted.el.textContent).toContain("endue에 로그인");
  signIn();
  await loadEndue(ctx);
  expect(mounted.el.querySelector<HTMLInputElement>('[name="name"]')?.value).toBe("");
  mounted.off?.();
});
