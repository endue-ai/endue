/**
 * A month to pick a day from (ADR 0955), and a date field that opens one. The arrows move by a day and a
 * week, Home and End to the ends of the week, Page Up and Page Down by a month and with Shift by a year;
 * Enter picks. A day is a date field's own value, `2026-12-24`, so no time zone moves it.
 */
import { followLanguage, uiLocale, uiWord } from "../elements/words";
import { iconPicture } from "../icon-picture";
import { make } from "./make";
import { popover } from "./popover";

export interface MonthOptions {
  /** The day picked; none when empty. */
  value?: string;
  /** The first and the last day that can be picked. */
  min?: string;
  max?: string;
  /** The week's first day, 0 for Sunday to 6; the language's own when left out. */
  weekStart?: number;
  /** Called with the day the person picks. */
  pick(day: string): void;
}

const DAY = 86_400_000;
const WEEK = 7;
/** Six weeks hold every month, so the panel keeps its height. */
const WEEKS = 6;

/** The days from 1970 to `day`, or nothing for what is no day. */
const countOf = (day = "") => {
  const at = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(at) ? undefined : at / DAY;
};
const dayOf = (count: number) => new Date(count * DAY).toISOString().slice(0, 10);

const todayIs = () => {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY;
};

/** The same day `months` later, or the last of a shorter month: 31 January, then 28 February. */
export function monthsOn(day: string, months: number): string {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  const end = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return dayOf(Date.UTC(year, month - 1 + months, Math.min(date, end)) / DAY);
}

/** The first day of the week where `locale` is spoken, 0 for Sunday. */
export function weekStartOf(locale: string | undefined): number {
  type Weeks = { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } };
  try {
    const spoken = new Intl.Locale(locale ?? new Intl.DateTimeFormat().resolvedOptions().locale);
    const weeks = spoken as unknown as Weeks;
    return (weeks.getWeekInfo?.() ?? weeks.weekInfo ?? { firstDay: 1 }).firstDay % WEEK;
  } catch {
    return 1;
  }
}

/** Draws a month in `host`. Its one tab stop is the day picked, or today. */
export function monthPicker(host: HTMLElement, options: MonthOptions): void {
  const doc = host.ownerDocument;
  const locale = uiLocale(host);
  const written = (how: Intl.DateTimeFormatOptions) => {
    const format = new Intl.DateTimeFormat(locale, { ...how, timeZone: "UTC" });
    return (count: number) => format.format(count * DAY);
  };
  const monthOf = written({ year: "numeric", month: "long" });
  const wholeDay = written({ dateStyle: "full" });
  const weekday = { short: written({ weekday: "short" }), long: written({ weekday: "long" }) };
  const start = options.weekStart ?? weekStartOf(locale);
  const [first, final] = [countOf(options.min) ?? -Infinity, countOf(options.max) ?? Infinity];
  const within = (count: number) => Math.max(first, Math.min(final, count));
  const today = todayIs();
  let picked = countOf(options.value);
  let at = within(picked ?? today);

  const title = make(doc, "strong", { class: "desk-month-title", "aria-live": "polite" });
  const days = make(doc, "table", { class: "desk-month-days", role: "grid" });
  const beside = (word: "date.previous" | "date.next", months: number) => {
    const name = uiWord(host, word);
    const button = make(doc, "button", {
      type: "button",
      class: "desk-icon-btn",
      "aria-label": name,
    });
    button.append(iconPicture(months < 0 ? "chevron-left" : "chevron-right", 16, doc));
    button.addEventListener("click", () => {
      at = within(countOf(monthsOn(dayOf(at), months)) ?? at);
      draw();
    });
    return button;
  };

  const weekOf = (count: number) => {
    // 1 January 1970 was a Thursday.
    const since = (((count + 4 - start) % WEEK) + WEEK) % WEEK;
    return count - since;
  };
  const row = <T>(cell: (i: number) => T) => Array.from({ length: WEEK }, (_, i) => cell(i));
  function draw() {
    const month = dayOf(at).slice(0, 7);
    const from = weekOf(countOf(`${month}-01`) ?? at);
    title.textContent = monthOf(at);
    days.setAttribute("aria-label", title.textContent);
    const heads = row((i) => {
      const name = { scope: "col", abbr: weekday.long(from + i) };
      return make(doc, "th", name, weekday.short(from + i));
    });
    const weeks = Array.from({ length: WEEKS }, (_, week) =>
      make(
        doc,
        "tr",
        {},
        ...row((i) => make(doc, "td", {}, dayButton(from + week * WEEK + i, month))),
      ),
    );
    days.replaceChildren(
      make(doc, "thead", {}, make(doc, "tr", {}, ...heads)),
      make(doc, "tbody", {}, ...weeks),
    );
  }
  function dayButton(count: number, month: string) {
    const day = dayOf(count);
    const button = make(doc, "button", {
      type: "button",
      class: "desk-month-day",
      tabindex: count === at ? "0" : "-1",
      "data-day": day,
      "data-out": day.startsWith(month) ? null : "",
      "aria-label": wholeDay(count),
      "aria-pressed": String(count === picked),
      "aria-current": count === today ? "date" : null,
    });
    button.textContent = String(Number(day.slice(8)));
    button.disabled = count !== within(count);
    return button;
  }
  const focus = () => days.querySelector<HTMLElement>('[tabindex="0"]')?.focus();

  days.addEventListener("click", (event) => {
    const day = (event.target as Element).closest<HTMLElement>("[data-day]")?.dataset.day;
    if (!day) return;
    picked = at = countOf(day) ?? at;
    draw();
    focus();
    options.pick(day);
  });
  days.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const forward = doc.defaultView?.getComputedStyle(host).direction === "rtl" ? -1 : 1;
    const months = event.shiftKey ? 12 : 1;
    const to: Record<string, () => number | undefined> = {
      ArrowLeft: () => at - forward,
      ArrowRight: () => at + forward,
      ArrowUp: () => at - WEEK,
      ArrowDown: () => at + WEEK,
      Home: () => weekOf(at),
      End: () => weekOf(at) + WEEK - 1,
      PageUp: () => countOf(monthsOn(dayOf(at), -months)),
      PageDown: () => countOf(monthsOn(dayOf(at), months)),
    };
    const next = to[event.key]?.();
    if (next === undefined) return;
    event.preventDefault();
    at = within(next);
    draw();
    focus();
  });

  host.classList.add("desk-month");
  const head = make(doc, "div", { class: "desk-month-head" }, title);
  head.append(beside("date.previous", -1), beside("date.next", 1));
  host.replaceChildren(head, days);
  draw();
}

/**
 * Gives `input` (`<input type="date" class="desk-field">`) a button that opens a month beside it. The
 * field stays the browser's own, so a date can be typed in the order the person's system writes one.
 */
export function dateField(
  input: HTMLInputElement,
  options: { weekStart?: () => number | undefined } = {},
): void {
  const doc = input.ownerDocument;
  const box = make(doc, "span", { class: "desk-date" });
  const button = make(doc, "button", { type: "button", class: "desk-icon-btn" });
  button.append(iconPicture("calendar", 16, doc));
  const panel = make(doc, "div", { class: "desk-popover" });
  const say = () => {
    for (const part of [button, panel]) part.setAttribute("aria-label", uiWord(input, "date.pick"));
  };
  say();
  followLanguage(box, say);
  input.replaceWith(box);
  box.append(input, button, panel);

  const layer = popover(button, panel, {
    anchor: box,
    opens() {
      const month = make(doc, "div");
      panel.replaceChildren(month);
      const weekStart = options.weekStart?.();
      monthPicker(month, {
        value: input.value,
        min: input.min,
        max: input.max,
        ...(weekStart === undefined ? {} : { weekStart }),
        pick(day) {
          layer.close();
          if (day === input.value) return;
          input.value = day;
          for (const event of ["input", "change"])
            input.dispatchEvent(new Event(event, { bubbles: true }));
        },
      });
    },
    focus: () => panel.querySelector<HTMLElement>('[tabindex="0"]'),
  });
  // WebKit opens a month of its own on a press, and a `<label>` around the field would pass a press on
  // the panel on to the field.
  for (const part of [input, panel])
    part.addEventListener("click", (event) => event.preventDefault());
  const follow = () => {
    button.disabled = input.disabled || input.readOnly;
  };
  follow();
  const changes = { attributes: true, attributeFilter: ["disabled", "readonly"] };
  new MutationObserver(follow).observe(input, changes);
}
