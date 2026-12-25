// The app outside the desk a call of hers works in (ADR 0790): her own Mac commands, and computer
// calls that name an app or one of its windows.
import { describe, expect, it } from "vitest";
import { appName, osAnsweredOf, osAppOf, osHintOf, osKey } from "./os-apps";

describe("the app outside the desk a call works in", () => {
  it("her own Mac commands name their app", () => {
    expect(osAppOf("desk.apple-mail.find")).toEqual({ app: "com.apple.mail", name: "Mail" });
    expect(osAppOf("desk.apple-notes.add")).toEqual({ app: "com.apple.Notes", name: "Notes" });
    expect(osAppOf("desk.safari.read")).toEqual({ app: "com.apple.Safari", name: "Safari" });
    expect(osAppOf("desk.reminders.find")).toEqual({
      app: "com.apple.reminders",
      name: "Reminders",
    });
    expect(osAppOf("desk.windows.focus"), "a desk command is the desk's").toBeUndefined();
    expect(osAppOf("endue.mail.latest"), "the desk's Mail app is a window on it").toBeUndefined();
  });

  it("a computer call names the app its arguments name, and a window by the OS's number", () => {
    const hint = osHintOf("endue.computer.click", { app: " com.apple.Pages ", window: 4182 });
    expect(hint).toEqual({ app: "com.apple.Pages", window: 4182 });
    expect(osAppOf("endue.computer.click", hint)).toEqual({
      app: "com.apple.Pages",
      name: "Pages",
      window: 4182,
    });
    expect(osAppOf("endue.computer.type", { app: "Keynote" })).toEqual({
      app: "Keynote",
      name: "Keynote",
    });
    expect(osAppOf("endue.computer.screenshot", { window: 7 })).toEqual({
      app: "",
      name: "Computer",
      window: 7,
    });
  });

  it("the phone's tool works in the mirror, whichever of the iPhone's apps it names", () => {
    const hint = osHintOf("endue.computer.phone", { app: "배달한끼", steps: [] });
    expect(osAppOf("endue.computer.phone", hint)).toEqual({
      app: "com.apple.ScreenContinuity",
      name: "iPhone",
    });
    const answer = { app: { name: "iPhone 미러링", bundleId: "com.apple.ScreenContinuity" } };
    expect(osAnsweredOf("endue.computer.phone", answer)).toBeUndefined();
  });

  it("a computer call that names no app, or names one badly, works in none", () => {
    expect(osHintOf("endue.computer.screenshot", {})).toBeUndefined();
    expect(osHintOf("endue.computer.click", { app: "  ", window: -1 })).toBeUndefined();
    expect(osHintOf("endue.computer.click", { window: 2.5 })).toBeUndefined();
    expect(osHintOf("endue.computer.click", null)).toBeUndefined();
    expect(osHintOf("endue.files.read", { app: "Mail" }), "not a computer call").toBeUndefined();
    expect(osAppOf("endue.computer.click")).toBeUndefined();
    expect(osAppOf("endue.computer.click", {})).toBeUndefined();
  });

  it("a row is called after the bundle id's last part, and keyed by the app, else its window", () => {
    expect(appName("com.microsoft.VSCode")).toBe("VSCode");
    expect(appName("com.apple.finder")).toBe("Finder");
    expect(appName("Final Cut Pro")).toBe("Final Cut Pro");
    expect(appName("e.g")).toBe("e.g");
    expect(osKey({ app: "com.apple.Notes" })).toBe("app:os:com.apple.notes");
    expect(osKey({ app: "", window: 7 })).toBe("app:os:#7");
  });

  it("a computer call's answer names the app it reached, by its name (ADR 0792)", () => {
    const pressed = { summary: "AXPress", app: { name: " Safari ", pid: 412 } };
    expect(osAnsweredOf("endue.computer.click", pressed)).toEqual({ app: "Safari" });
    expect(osAnsweredOf("endue.computer.type", { summary: "type" })).toBeUndefined();
    expect(osAnsweredOf("endue.computer.look", { app: { name: "" } })).toBeUndefined();
    expect(osAnsweredOf("endue.mail.find", pressed), "not a computer call").toBeUndefined();
    expect(osAnsweredOf("endue.computer.click", null)).toBeUndefined();
  });
});
