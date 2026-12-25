import { showFieldError } from "@endue-ai/ui";
import { almanac } from "./almanac.js";
import { Clock, FIRST, LAST } from "./clock.js";
import { findLunarDate, seoulLunar } from "./lunar-jump.js";
import { observatory } from "./observatory.js";

const speeds = [0.25, 1, 60, 3600, 86400, 2592000, 31557600];
export function mountPage(doc, messages) {
  const get = (id) => doc.getElementById(id);
  const t = (key, params) => messages.t(key, params);
  const clock = new Clock();
  let view = "orbits",
    direction = 1,
    speed = 1;
  let zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  let dateFormat, timeFormat, timer, frameSecond;
  const orbital = observatory(
    get,
    t,
    () => messages.language(),
    () => clock.read(),
  );
  const book = almanac(get, t, seek);
  function draw(force = false) {
    const ms = clock.read(),
      second = Math.floor(ms / 1000);
    if (force || second !== frameSecond) {
      const time = get("current-time");
      time.textContent = timeFormat.format(ms);
      time.dateTime = new Date(ms).toISOString();
      get("current-date").textContent = `${dateFormat.format(ms)} · ${zone}`;
      frameSecond = second;
    }
    get("play").textContent = t(clock.rate === 0 ? "play" : "pause");
    get("reverse").setAttribute("aria-pressed", String(direction < 0));
    if (view === "orbits") orbital.draw(ms);
    if (view === "calendars") book.calendars(ms);
    if (view === "terms") book.terms(ms);
  }
  function seek(ms) {
    clock.seek(ms);
    draw(true);
  }
  function configureZone() {
    const locale = messages.language();
    dateFormat = new Intl.DateTimeFormat(locale, { timeZone: zone, dateStyle: "long" });
    timeFormat = new Intl.DateTimeFormat(locale, {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    book.reset(locale, zone);
  }
  function translate() {
    doc.documentElement.lang = messages.language();
    doc.title = t("title");
    for (const element of doc.querySelectorAll("[data-word]"))
      element.textContent = t(element.dataset.word);
    for (const element of doc.querySelectorAll("[data-label]"))
      element.setAttribute("aria-label", t(element.dataset.label));
    get("rate").replaceChildren(
      ...speeds.map((v, i) => new Option(t(`speed.step${i}`), String(v))),
    );
    get("rate").value = String(speed);
    configureZone();
    orbital.rebuild();
    draw(true);
  }
  function showView(tab) {
    view = tab;
    for (const btn of doc.querySelectorAll("[data-tab]")) {
      const active = btn.dataset.tab === view;
      btn.setAttribute("aria-pressed", String(active));
      get(btn.dataset.tab).hidden = !active;
    }
    draw(true);
  }
  for (const btn of doc.querySelectorAll("[data-tab]"))
    btn.addEventListener("click", () => showView(btn.dataset.tab));
  get("play").addEventListener("click", () => {
    clock.setRate(clock.rate ? 0 : direction * speed);
    draw();
  });
  get("rate").addEventListener("change", (e) => {
    speed = Number(e.target.value);
    if (clock.rate) clock.setRate(direction * speed);
    draw();
  });
  get("reverse").addEventListener("click", () => {
    direction *= -1;
    if (clock.rate) clock.setRate(direction * speed);
    draw();
  });
  get("now").addEventListener("click", () => {
    clock.resumeLive();
    direction = 1;
    speed = 1;
    get("rate").value = "1";
    draw(true);
  });
  const zones = [...new Set([zone, "UTC", "Asia/Seoul", ...Intl.supportedValuesOf("timeZone")])];
  get("zone").replaceChildren(...zones.map((z) => new Option(z, z)));
  get("zone").value = zone;
  get("zone").addEventListener("change", (e) => {
    zone = e.target.value;
    configureZone();
    draw(true);
  });
  const setMode = () => {
    const lunar = get("date-mode").value === "lunar";
    get("solar-field").hidden = lunar;
    get("date-input").disabled = lunar;
    get("lunar-fields").hidden = !lunar;
    for (const el of get("lunar-fields").querySelectorAll("input")) el.disabled = !lunar;
    showFieldError(get("date-input"), get("date-error"));
  };
  get("date-mode").addEventListener("change", setMode);
  get("time-settings").addEventListener("toggle", () => {
    if (!get("time-settings").open) return;
    const ms = clock.read();
    get("date-input").value = new Date(ms).toISOString().slice(0, 19);
    const date = seoulLunar(ms);
    for (const key of ["year", "month", "day"]) get(`lunar-${key}`).value = String(date[key]);
    get("lunar-leap").checked = date.leap;
    setMode();
  });
  get("jump").addEventListener("submit", (event) => {
    event.preventDefault();
    const lunar = get("date-mode").value === "lunar";
    const ms = lunar
      ? findLunarDate(
          ...["year", "month", "day"].map((key) => Number(get(`lunar-${key}`).value)),
          get("lunar-leap").checked,
        )
      : Date.parse(`${get("date-input").value}Z`);
    if (ms === null || !Number.isFinite(ms) || ms < FIRST || ms > LAST) {
      const field = get(lunar ? "lunar-year" : "date-input");
      showFieldError(field, get("date-error"), t("invalidDate"));
      return;
    }
    get("time-settings").open = false;
    seek(ms);
  });
  // Anchor simulation time independently of painting. Hidden surfaces catch up in one step.
  function schedule() {
    clearTimeout(timer);
    if (doc.hidden) return;
    draw();
    const reduced =
      doc.documentElement.dataset.motion === "reduce" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    timer = setTimeout(
      schedule,
      view === "orbits" && Math.abs(clock.rate) > 1 && !reduced ? 100 : 1000,
    );
  }
  doc.addEventListener("visibilitychange", schedule);
  translate();
  schedule();
  const off = messages.onChange(translate);
  return () => {
    off();
    clearTimeout(timer);
    doc.removeEventListener("visibilitychange", schedule);
  };
}
