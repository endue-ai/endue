// @vitest-environment jsdom
// The talk line of the first run's frame (line.js, ADR 0997): asleep it only says what it is for;
// a question wakes it, and Enter answers there, where the person talks to Eris on the desk too.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { dock, hearing, lineOf, MAX_ANSWER, wake } from "../ui/line.js";
import { catalogWords, setWords } from "../ui/words.js";

// Under jsdom a module's URL is not a file's: read the catalogs by their paths.
const read = (lang: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, `../messages/${lang}.json`), "utf8")) as Record<
    string,
    string
  >;

function frame() {
  document.body.innerHTML = '<div id="frame"></div>';
  const root = document.getElementById("frame") as HTMLElement;
  root.append(dock());
  const line = lineOf(root);
  if (!line) throw Error("no line");
  return { root, line };
}

const submit = (form: HTMLFormElement) =>
  form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));

beforeEach(() => setWords(catalogWords(read("en"), read("en")), "en"));

test("asleep the line says what it is for and takes no key", () => {
  const { root, line } = frame();
  expect(root.querySelector(".dock .eris-slot")).not.toBeNull();
  expect(line.form.dataset.asleep).toBe("");
  expect(line.input.disabled).toBe(true);
  expect(line.input.className).toContain("desk-field");
  expect(line.input.placeholder).toBe("Talk to Eris");
  expect(line.input.getAttribute("aria-label")).toBe("Talk to Eris");
  expect(line.input.maxLength).toBe(MAX_ANSWER);
  expect(root.querySelector("kbd.desk-kbd")?.getAttribute("aria-hidden")).toBe("true");
  // A frame that does not stand yet has no line.
  expect(lineOf(document.createElement("div"))).toBeNull();
  expect(lineOf(null)).toBeNull();
});

test("a question wakes it with its own name and example, and Enter gives the answer", () => {
  const { line } = frame();
  const answer = vi.fn();
  const sleep = wake(line, { label: "Type a task", placeholder: "Find time for a walk", answer });
  expect(line.form.dataset.asleep).toBeUndefined();
  expect(line.input.disabled).toBe(false);
  expect(document.activeElement).toBe(line.input);
  expect(line.input.getAttribute("aria-label")).toBe("Type a task");
  expect(line.input.placeholder).toBe("Find time for a walk");
  line.input.value = "Plan my week";
  expect(submit(line.form)).toBe(false); // the page keeps the form from leaving
  expect(answer).toHaveBeenCalledWith("Plan my week");
  // An empty Enter answers with nothing: the scene decides what an empty answer means.
  line.input.value = "";
  submit(line.form);
  expect(answer).toHaveBeenLastCalledWith("");
  sleep();
  expect(line.input.disabled).toBe(true);
  expect(line.input.value).toBe("");
  expect(line.input.placeholder).toBe("Talk to Eris");
  // Asleep, a stray submit answers nobody; putting it to sleep twice changes nothing.
  submit(line.form);
  expect(answer).toHaveBeenCalledTimes(2);
  expect(() => sleep()).not.toThrow();
});

test("the next question gets the line after the one before let go, and only its own answers", () => {
  const { line } = frame();
  const task = vi.fn();
  const layout = vi.fn();
  wake(line, { label: "Type a task", placeholder: "Find time for a walk", answer: task })();
  const sleep = wake(line, { label: "Name this layout", placeholder: "Morning", answer: layout });
  line.input.value = "아침 회의";
  submit(line.form);
  expect(task).not.toHaveBeenCalled();
  expect(layout).toHaveBeenCalledWith("아침 회의");
  sleep();
});

test("what she hears shows in the line and is said to a screen reader, in the desk's language", () => {
  const { line } = frame();
  const sleep = wake(line, { label: "Type a task", placeholder: "", answer: vi.fn() });
  hearing(line, "plan my");
  expect(line.input.value).toBe("plan my");
  expect(line.form.dataset.hearing).toBe("");
  expect(line.status.textContent).toBe("Listening");
  // Words past the line's length are cut where the line ends.
  hearing(line, "가".repeat(MAX_ANSWER + 20));
  expect(line.input.value).toHaveLength(MAX_ANSWER);
  hearing(line, "");
  expect(line.form.dataset.hearing).toBeUndefined();
  expect(line.status.textContent).toBe("");
  setWords(catalogWords(read("ko"), read("en")), "ko");
  hearing(line, "내일");
  expect(line.status.textContent).toBe("듣는 중");
  // Sleep clears what was heard and its mark.
  sleep();
  expect(line.form.dataset.hearing).toBeUndefined();
  expect(line.input.placeholder).toBe("Eris에게 말하기");
});
