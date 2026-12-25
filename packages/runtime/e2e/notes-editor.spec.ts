// Notes' editor in its own sandboxed frame, as a person meets it (ADR 0990): finding and replacing from
// the keyboard with an input method, a Markdown note that shows what it is while words are composed in
// it, the preview's pictures with those notes may not read yet, a long note back from sleep where it was
// left, and the bar in a narrow window. What each part answers by itself is in apps/notes/tests.
import { type CDPSession, expect, type FrameLocator, type Page, test } from "@playwright/test";
import { DESK, openShell } from "./shell-helpers";

test.use({ viewport: DESK });

const NOTES = "endue.notes";
const HELLO = "example.hello-ui";

const run = (page: Page, id: string, args: Record<string, unknown> = {}) =>
  page.evaluate(
    ([command, payload]) => window.__shell.desk.runtime.commands.run(command, payload),
    [id, args] as const,
  );

/** Put a text file on the fixture's disk. */
const write = (page: Page, path: string, text: string) =>
  page.evaluate(
    ([path, text]) => {
      let raw = "";
      for (const byte of new TextEncoder().encode(text)) raw += String.fromCharCode(byte);
      window.__shell.files[path] = `data:text/plain;base64,${btoa(raw)}`;
    },
    [path, text] as const,
  );

/** Open a note in a window over the whole desk. */
async function openNote(page: Page, path: string, text: string): Promise<FrameLocator> {
  await write(page, path, text);
  await run(page, "desk.files.open", { path });
  await page.evaluate((id) => window.__shell.wm.fill(id, "full"), NOTES);
  const notes = page.frameLocator(`.desk-surface[data-surface="${NOTES}"] iframe`);
  await expect(textOf(notes)).toBeFocused();
  return notes;
}

const textOf = (notes: FrameLocator) => notes.locator(".note-viewport .cm-content");
/** The complete text and the selection, which the native field keeps for the page. */
const field = (notes: FrameLocator) =>
  notes.locator("#note-text").evaluate((node: HTMLTextAreaElement) => ({
    text: node.value,
    selected: node.value.slice(node.selectionStart, node.selectionEnd),
    caret: node.selectionStart,
  }));

/** Type `words` as a Korean input method does: a syllable at a time, then kept. */
async function compose(ime: CDPSession, words: string): Promise<void> {
  for (let end = 1; end <= words.length; end++)
    await ime.send("Input.imeSetComposition", {
      text: words.slice(0, end),
      selectionStart: end,
      selectionEnd: end,
    });
  await ime.send("Input.insertText", { text: words });
}

test("words are found and replaced from the keyboard, and one undo brings them all back", async ({
  page,
}) => {
  await openShell(page, "?files=1&apps=1&lang=ko");
  const text = `# 주간 회의\n\n회의는 월요일이에요. **회의** 자료는 미리 봐요.\n${"\n쉬는 줄\n".repeat(80)}\n마지막 회의 메모\n`;
  const notes = await openNote(page, "~/Notes/회의.md", text);
  const ime = await page.context().newCDPSession(page);
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("ControlOrMeta+f");
  const bar = notes.getByRole("search", { name: "찾기 및 바꾸기" });
  const find = bar.getByRole("textbox", { name: "찾기", exact: true });
  const count = bar.getByRole("status");
  await expect(find).toBeFocused();
  await expect(count).toHaveText("");

  // The first match shows as soon as the words are there, and the person keeps typing in the bar.
  await compose(ime, "회의");
  await expect(find).toHaveValue("회의");
  await expect(count).toHaveText("4건 중 1번째");
  await expect(find).toBeFocused();
  await expect(notes.locator(".cm-searchMatch-selected")).toHaveText("회의");
  await expect(notes.locator(".cm-searchMatch")).toHaveCount(3);

  // From match to match and round, each brought into sight.
  const scrolled = () => notes.locator(".cm-scroller").evaluate((node) => node.scrollTop);
  await page.keyboard.press("Shift+Enter");
  await expect(count).toHaveText("4건 중 4번째");
  await expect(notes.locator(".cm-searchMatch-selected")).toBeInViewport();
  expect(await scrolled()).toBeGreaterThan(500);
  await page.keyboard.press("Enter");
  await expect(count).toHaveText("4건 중 1번째");
  await expect.poll(scrolled).toBeLessThan(100);

  // One, then the rest as a single step.
  await page.keyboard.press("Tab");
  const replacement = bar.getByRole("textbox", { name: "바꿀 내용" });
  await expect(replacement).toBeFocused();
  await compose(ime, "모임");
  await page.keyboard.press("Enter");
  await expect(count).toHaveText("3건 중 1번째");
  expect((await field(notes)).text).toContain("# 주간 모임\n\n회의는");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(count).toHaveText("3건 바꿈");
  expect((await field(notes)).text).toBe(text.replaceAll("회의", "모임"));

  // Escape goes back to the text, where undo is.
  await page.keyboard.press("Escape");
  await expect(bar).toBeHidden();
  await expect(textOf(notes)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  expect((await field(notes)).text).toBe(text.replace("회의", "모임"));
  await page.keyboard.press("ControlOrMeta+z");
  expect((await field(notes)).text).toBe(text);

  // From the preview the text comes back, with the words still in the bar.
  await notes.getByRole("button", { name: "미리 보기" }).click();
  await expect(textOf(notes)).toBeHidden();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(textOf(notes)).toBeVisible();
  await expect(find).toBeFocused();
  await expect(find).toHaveValue("회의");
});

test("a Markdown note shows what it is, and a composed word keeps its place and takes its look", async ({
  page,
}) => {
  await openShell(page, "?files=1&apps=1&lang=ko");
  const code = 'const a = "**not bold**";';
  const notes = await openNote(
    page,
    "~/Notes/look.md",
    `## 할 일 **굵게** 하기\n\n끝난 일은 ~~지워요~~\n\n${code}\n`,
  );
  const editor = textOf(notes);
  const line = (n: number) => editor.locator(".cm-line").nth(n);
  await expect(line(0)).toHaveClass(/md-heading/u);
  await expect(line(0)).toHaveCSS("font-weight", "700");
  await expect(line(2).locator(".md-strike")).toHaveText("지워요");
  await expect(line(4).locator(".md-strong")).toHaveText("not bold");
  await expect(line(4)).not.toHaveClass(/md-fenced/u);

  // Into the bold words, between their two syllables.
  await page.keyboard.press("ControlOrMeta+Home");
  for (let i = 0; i < "## 할 일 **굵".length; i++) await page.keyboard.press("ArrowRight");
  const ime = await page.context().newCDPSession(page);
  await compose(ime, "직하");
  await expect(line(0)).toHaveText("## 할 일 **굵직하게** 하기");
  await expect(line(0).locator(".md-strong")).toHaveText("굵직하게");
  expect(await field(notes)).toMatchObject({ caret: "## 할 일 **굵직하".length });

  // Code opened above takes the lines under it with it, and undo gives them back.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Home");
  await page.keyboard.type("```js");
  await expect(line(4)).toHaveClass(/md-fenced/u);
  await expect(line(4).locator(".md-strong")).toHaveCount(0);
  for (let i = 0; i < 5; i++) await page.keyboard.press("Backspace");
  await expect(line(4)).not.toHaveClass(/md-fenced/u);
  await expect(line(4).locator(".md-strong")).toHaveCount(1);

  // A plain text file, in a window of its own, stays plain.
  await write(page, "~/Notes/plain.txt", "# 1번\n**별표**\n");
  await run(page, "desk.files.open", { path: "~/Notes/plain.txt" });
  const plain = page
    .frameLocator('[data-surface^="endue.notes"].is-focused iframe')
    .getByRole("textbox", { name: "plain.txt" });
  await expect(plain.locator(".cm-line").first()).toHaveText("# 1번");
  await expect(plain.locator("[class*=md-]")).toHaveCount(0);
});

test("the preview draws tables, tasks and pictures, and asks for the files notes may not read", async ({
  page,
}) => {
  await openShell(page, "?files=1&apps=1&lang=en");
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  const locked = "~/Pictures/산 사진.png";
  await page.evaluate((locked) => {
    const { files, stub } = window.__shell;
    const picture = files["~/Documents/picture.png"] ?? "";
    files["~/Notes/바다.png"] = picture;
    files[locked] = picture;
    const asked: unknown[] = [];
    (window as unknown as { __asked: unknown[] }).__asked = asked;
    // The core refuses a file outside the app's grants, until the person allows it.
    const original = stub.call.bind(stub);
    stub.call = (request, caller) => {
      if (caller === "endue.notes" && request.method === "perm.request") {
        asked.push(request.params);
        const { permission } = request.params;
        const grant = { id: "g-picture", caller, permission, grantedAt: "2026-12-25T00:00:00Z" };
        return Promise.resolve({ id: request.id, ok: true, result: { granted: true, grant } });
      }
      if (caller === "endue.notes" && request.method === "fs.url") {
        const { path } = request.params;
        if (path === locked && asked.length === 0) {
          const error = { code: "permission_denied" as const, message: `no grant covers ${path}` };
          return Promise.resolve({ id: request.id, ok: false, error });
        }
      }
      return original(request, caller);
    };
  }, locked);
  const notes = await openNote(
    page,
    "~/Notes/trip.md",
    `# Trip

| Place | Days |
| :--- | ---: |
| Jeju | 3 |

- [x] Tickets
- [ ] Rooms

![Sea](바다.png)

![Hill](<../Pictures/산 사진.png>)

![Web](https://pictures.example/a.png)

![Lost](lost.png)
`,
  );
  await notes.getByRole("button", { name: "Preview" }).click();
  const preview = notes.locator("#note-rendered");
  await expect(preview.getByRole("table")).toContainText("Jeju");
  await expect(preview.locator(".task")).toHaveCount(2);
  const loaded = (name: string) =>
    preview
      .getByRole("img", { name })
      .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)
      .catch(() => false);
  await expect.poll(() => loaded("Sea")).toBe(true);
  await expect(preview.locator("img")).toHaveCount(1);
  await expect(preview).toContainText("Hill");
  await expect(preview).toContainText("Web");
  await expect(preview).toContainText("Lost");

  // Only the one that may not be read is asked for, by its name, and only once pressed for.
  const refused = notes.locator("#note-refused");
  await expect(refused).toContainText("1 picture is not shown: Notes is not allowed to read it.");
  const asked = () => page.evaluate(() => (window as unknown as { __asked: unknown[] }).__asked);
  expect(await asked()).toEqual([]);
  await refused.getByRole("button", { name: "Allow" }).click();
  await expect.poll(() => loaded("Hill")).toBe(true);
  await expect(refused).toBeHidden();
  expect(await asked()).toEqual([
    {
      permission: { permission: "fs:read", paths: [locked] },
      reason: "To show the pictures in trip.md",
      again: true,
    },
  ]);
  expect(requests.filter((url) => url.includes("pictures.example"))).toEqual([]);
});

for (const [where, fill] of [
  ["the window it had", "full"],
  ["a window half as wide", "left"],
] as const)
  test(`a long note comes back from sleep at the line it was left at, in ${where}`, async ({
    page,
  }) => {
    await openShell(page, "?files=1&apps=1&testApps=1&lang=en");
    const lines = Array.from(
      { length: 600 },
      (_, i) => `${i + 1}. ${"the note goes on over the end of its line ".repeat(i % 9)}`,
    );
    const notes = await openNote(page, "~/Notes/long.md", lines.join("\n"));
    const scroller = notes.locator(".cm-scroller");
    /** The first line in sight: its number, and how many of its pixels are over the top. */
    const first = () =>
      scroller.evaluate((node) => {
        const { top } = node.getBoundingClientRect();
        const line = [...node.querySelectorAll(".cm-line")].find(
          (one) => one.getBoundingClientRect().bottom > top + 1,
        );
        if (!line) return undefined;
        const over = Math.round(top - line.getBoundingClientRect().top);
        return { line: Number.parseInt(line.textContent ?? "", 10), over };
      });
    // Somewhere in the middle, with a word typed under the first line in sight.
    await scroller.evaluate((node) => {
      node.scrollTop = Math.floor(node.scrollHeight / 2) + 7;
    });
    await expect.poll(async () => (await first())?.line ?? 0).toBeGreaterThan(200);
    const box = await scroller.boundingBox();
    if (!box) throw new Error("the note is out of sight");
    await page.mouse.click(box.x + 60, box.y + 70);
    await page.keyboard.type("KEPT");
    const at = await first();
    const kept = await field(notes);
    expect(kept.text).toContain("KEPT");

    await run(page, "desk.apps.open", { app: HELLO });
    await page.evaluate((ids) => window.__shell.wm.keep(ids), [HELLO]);
    await expect(
      page.locator(`.desk-surface[data-surface="${NOTES}"] .desk-surface-placeholder`),
    ).toHaveCount(1);
    await page.evaluate(([id, fill]) => window.__shell.wm.fill(id, fill), [NOTES, fill] as const);
    await page.evaluate((ids) => window.__shell.wm.keep(ids), [HELLO, NOTES]);
    await expect(textOf(notes)).toBeVisible();
    await expect.poll(async () => (await field(notes)).text).toBe(kept.text);
    expect(await field(notes)).toEqual(kept);
    // The same words at the top, however many rows the lines over them take by then.
    if (fill === "full") await expect.poll(first).toEqual(at);
    else await expect.poll(async () => (await first())?.line).toBe(at?.line);
  });

for (const lang of ["ko", "de", "fr"])
  test(`the find bar fits a phone's width in ${lang}, in the desk's colours and the system's own`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openShell(page, `?files=1&apps=1&lang=${lang}`);
    const long = "아침에는 회의실에서 만나고 점심에는 식당에서 이어서 이야기해요. ".repeat(3);
    const notes = await openNote(page, "~/Notes/a.md", `# endue\n\nendue endue\n\n${long}\n`);
    await notes.locator("#note-find").click();
    await page.keyboard.type("endue");
    await expect(notes.locator(".cm-searchMatch-selected")).toHaveCount(1);
    /** The parts whose words or controls reach out of the page. */
    const outside = () =>
      notes.locator("main").evaluate((main) => {
        const page = main.getBoundingClientRect();
        return [...main.querySelectorAll("#note-head *, .find-bar, .find-bar *")]
          .filter((part) => {
            const { left, right, width } = part.getBoundingClientRect();
            return width > 0 && (left < page.left - 1 || right > page.right + 1);
          })
          .map((part) => part.getAttribute("name") ?? part.id ?? part.className);
      });
    /** The words cut in two by the end of a row. */
    const cut = () =>
      textOf(notes)
        .locator(".cm-line")
        .nth(4)
        .evaluate((line) => {
          const text = line.firstChild as Text;
          return [...text.data.matchAll(/\S+/gu)]
            .filter(({ 0: word, index }) => {
              const range = document.createRange();
              range.setStart(text, index);
              range.setEnd(text, index + word.length);
              return range.getClientRects().length > 1;
            })
            .map(([word]) => word);
        });
    if (lang === "ko") expect(await cut()).toEqual([]);
    for (const scheme of ["light", "dark"]) {
      await run(page, `desk.theme.${scheme}`);
      await expect(notes.locator("html")).toHaveAttribute("data-scheme", scheme);
      expect(await outside()).toEqual([]);
    }
    await page.emulateMedia({ forcedColors: "active" });
    await expect(notes.locator(".cm-searchMatch-selected")).toHaveCSS("outline-width", "2px");
    expect(await outside()).toEqual([]);
  });
