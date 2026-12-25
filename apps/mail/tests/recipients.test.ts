// @vitest-environment jsdom
// Recipients from the contacts (ED-11, ADR 0482): with data:read for the person items of
// desk.contacts, To, Cc and Bcc suggest `Name <address>`; without it, nothing and no error.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { offerRecipients, PEOPLE, recipients } from "../ui/recipients.js";

const page = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");

const people = [
  {
    id: "c-mina",
    kind: "person",
    title: "Mina Seo",
    emails: ["mina@ledger.example", "mina@home.example"],
  },
  { id: "c-pip", kind: "person", title: "Pip Lee", emails: ["pip@pipes.example"] },
  { id: "c-bare", kind: "person", title: "bare@example.com", emails: ["bare@example.com"] },
  { id: "c-none", kind: "person", title: "No Address", phones: ["010-1111-2222"] },
  { id: "c-comma", kind: "person", title: "Park, Jun", emails: ["jun@example.com"] },
];

function composer() {
  document.documentElement.innerHTML = page.replace(/<script[\s\S]*?<\/script>/g, "");
  return document.getElementById("composer") as HTMLFormElement;
}

const field = (root: HTMLElement, name: string) =>
  root.querySelector(`[name=${name}]`) as HTMLInputElement;
/** What the field `name` offers when it is pressed, the list put away again. */
const suggested = (root: HTMLElement, name: string) => {
  const input = field(root, name);
  input.click();
  const list = document.getElementById(input.getAttribute("aria-controls") ?? "");
  const rows = [...(list?.querySelectorAll('[role="option"]') ?? [])].map((o) => o.textContent);
  input.click();
  return rows;
};

it("suggests_addresses_from_the_contacts_once_granted", async () => {
  const granted = {
    call: vi.fn(async (method: string, params: { scope: unknown; query: unknown }) => {
      expect(method).toBe("data.query");
      expect(params.scope).toEqual(PEOPLE);
      expect(params.query).toMatchObject({ kinds: ["person"], sources: ["desk.contacts"] });
      return { items: people };
    }),
  };
  let root = composer();
  offerRecipients(root, await recipients(granted));
  const expected = [
    // A comma in a name would end the recipient there, so the name is in quotes.
    '"Park, Jun" <jun@example.com>',
    "bare@example.com",
    "Mina Seo <mina@home.example>",
    "Mina Seo <mina@ledger.example>",
    "Pip Lee <pip@pipes.example>",
  ];
  for (const field of ["to", "cc", "bcc"]) expect(suggested(root, field)).toEqual(expected);
  expect(suggested(root, "subject")).toEqual([]);

  // A second recipient is suggested too, and the first stays.
  const to = field(root, "to");
  to.value = "pip@pipes.example, bare";
  to.dispatchEvent(new InputEvent("input", { bubbles: true }));
  document.querySelector<HTMLElement>('#composer [role="option"]')?.click();
  expect(to.value).toBe("pip@pipes.example, bare@example.com");

  // Not granted: nothing is suggested, and nothing is thrown.
  const refused = {
    call: vi.fn(async () => {
      throw Object.assign(new Error("not granted"), { code: "permission_denied" });
    }),
  };
  const list = await recipients(refused);
  expect(list).toEqual([]);
  root = composer();
  offerRecipients(root, list);
  for (const field of ["to", "cc", "bcc"]) expect(suggested(root, field)).toEqual([]);
});

it("reads_every_page_of_the_contacts", async () => {
  const pages = [{ items: people.slice(0, 2), cursor: "next" }, { items: people.slice(2) }];
  const bridge = { call: vi.fn(async () => pages.shift()) };
  expect(await recipients(bridge)).toHaveLength(5);
  expect(bridge.call).toHaveBeenCalledTimes(2);
});
