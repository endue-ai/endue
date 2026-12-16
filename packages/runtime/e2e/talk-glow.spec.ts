import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

test.use({ viewport: DESK });

/** Her talk phase held at `phase`, as her own tick would write it on her (ADR 0772). */
const holdTalk = (page: Page, phase: string | null) =>
  page.evaluate((ph) => {
    const eris = document.querySelector<HTMLElement & { held?: boolean }>(".shell .eris");
    if (!eris) throw new Error("Eris must be on the desk");
    (window as unknown as { heldTalk: string | null }).heldTalk = ph;
    if (!eris.held) {
      eris.held = true;
      const set = eris.setAttribute.bind(eris);
      const remove = eris.removeAttribute.bind(eris);
      const held = () => (window as unknown as { heldTalk: string | null }).heldTalk;
      eris.setAttribute = (name, value) => {
        if (name !== "data-talk") return set(name, value);
        const now = held();
        return now === null ? remove(name) : set(name, now);
      };
      eris.removeAttribute = (name) => {
        const now = held();
        return name === "data-talk" && now !== null ? set(name, now) : remove(name);
      };
    }
    if (ph === null) eris.removeAttribute("data-talk");
    else eris.setAttribute("data-talk", ph);
  }, phase);

const light = (page: Page) =>
  page.locator(".talk-pill").evaluate((pill) => {
    const style = getComputedStyle(pill);
    const glow = style.getPropertyValue("--talk-glow").trim();
    const probe = document.createElement("i");
    probe.style.color = glow;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return { border: style.borderTopColor, inset: style.boxShadow.includes("inset"), colour };
  });

const tokenColour = (page: Page, token: string) =>
  page.evaluate((name) => {
    const probe = document.createElement("i");
    probe.style.color = `var(${name})`;
    document.querySelector(".shell")?.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, token);

test("the talk line's edge is a hairline at rest and an even light inside it under the pointer and open (ADR 0772)", async ({
  page,
}) => {
  await openShell(page, "?lang=en");
  const pill = page.locator(".talk-pill");
  const rest = await light(page);
  expect(rest.inset).toBe(false);
  expect(rest.border).not.toBe("rgba(0, 0, 0, 0)");
  await pill.hover();
  await step(page, 400);
  const hover = await light(page);
  expect(hover).toMatchObject({ border: "rgba(0, 0, 0, 0)", inset: true });
  expect(hover.colour).toBe(await tokenColour(page, "--desk-ring"));
  await page.mouse.move(5, 5);
  await page.keyboard.press("Enter");
  await expect(page.locator(".composer-input")).toBeFocused();
  await step(page, 400);
  expect(await light(page)).toMatchObject({ border: "rgba(0, 0, 0, 0)", inset: true });
  // No outline over the light: it is the open line's focus.
  await expect(pill).toHaveCSS("outline-style", "none");
  // Send stands as far from the capsule's edge above, below and at the end: its circle is the
  // capsule's end drawn smaller.
  await page.keyboard.type("hello");
  const gaps = await page.locator(".composer-send").evaluate((send) => {
    const s = send.getBoundingClientRect();
    const p = (send.closest(".talk-pill") as HTMLElement).getBoundingClientRect();
    return {
      top: s.top - p.top,
      bottom: p.bottom - s.bottom,
      end: p.right - s.right,
      w: s.width,
      h: s.height,
    };
  });
  expect(gaps.w).toBe(gaps.h);
  expect(gaps.top).toBe(gaps.bottom);
  expect(Math.abs(gaps.end - gaps.top)).toBeLessThanOrEqual(1);
});

test("the light takes her gold while she listens or speaks and the warning while she asks; thinking leaves it at rest (ADR 0772)", async ({
  page,
}) => {
  await openShell(page, "?lang=en");
  const gold = await tokenColour(page, "--desk-eris");
  const warning = await tokenColour(page, "--desk-warning");
  for (const [phase, colour] of [
    ["listening", gold],
    ["speaking", gold],
    ["asking", warning],
  ] as const) {
    await holdTalk(page, phase);
    await step(page, 400);
    expect(await light(page), phase).toMatchObject({ inset: true, colour });
  }
  await holdTalk(page, "thinking");
  await step(page, 400);
  expect((await light(page)).inset).toBe(false);
  await holdTalk(page, null);
});
