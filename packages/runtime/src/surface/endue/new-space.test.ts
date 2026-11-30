// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { loadEndue } from "../../system/endue";
import { viewOf } from "../views";
import { testDesk, settle } from "./test-desk";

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
    .spyOn(ctx.bridge.studio!, "createSpace")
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
