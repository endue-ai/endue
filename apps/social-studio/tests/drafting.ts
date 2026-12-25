// What the tests of the writing side share: Reddit's account record beside the sample, a studio open in
// Drafts with a new draft, and the clicks and keys a person makes there.
import type { Item } from "../../../packages/bridge/src/index";
import { mount, RD, sample, vector } from "./harness";

export const ROOT = "~/Documents/Social Studio/Drafts";
export type Mounted = Awaited<ReturnType<typeof mount>>;

/** Reddit's account record: a title it requires, one picture, no video, deleting allowed. */
function redditRecord(): Item {
  const base = vector("record-social-account") as Item & { fields: Record<string, unknown> };
  const capabilities = {
    text: { max: 40000, required: false },
    title: { max: 300, required: true },
    media: {
      image: { max_count: 1, max_bytes: 20971520, types: ["image/jpeg", "image/png"] },
      video: false,
      required: false,
    },
    reply: true,
    delete_post: true,
    delete_comment: true,
  };
  return {
    ...base,
    id: "t2_s",
    source: RD,
    raw: { network: "reddit", account: RD.instance },
    fields: { ...base.fields, network: "reddit", capabilities },
  } as Item;
}

export const items = () => [...sample(), redditRecord()];
export const click = (el: Element | null | undefined) => (el as HTMLElement | null)?.click();
export const type = (el: Element | null | undefined, value: string) => {
  const field = el as HTMLInputElement | HTMLTextAreaElement;
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
};
export const text = (m: Mounted, selector: string) =>
  m.$$(selector).map((e) => e.textContent ?? "");
/** Settle until `done` holds: publishing goes through several bridge calls per account. */
export async function until(m: Mounted, done: () => unknown) {
  for (let i = 0; i < 40 && !done(); i++) await m.settle();
}
export const button = (m: Mounted, name: string) =>
  m.$$("button").find((b) => b.textContent === name && !b.closest("[hidden]"));

/** A mounted studio in Drafts with a new draft open. */
export async function drafting(options: Parameters<typeof mount>[0] = {}) {
  const m = await mount({ items: items(), ...options });
  m.key("4");
  await m.settle();
  click(m.$(".compose-new"));
  await m.settle();
  return m;
}
export async function choose(m: Mounted, ...keys: string[]) {
  for (const key of keys) click(m.$(`.compose-account input[data-account="${key}"]`));
  await m.settle();
}
