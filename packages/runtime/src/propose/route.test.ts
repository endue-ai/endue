import { describe, expect, it } from "vitest";
import { ABILITIES } from "../eris/abilities";
import { SETUP } from "../eris/setup-walk";
import { GESTURES, routeOf } from "./route";

const to = (text: string, proposing = true) => routeOf(text, proposing).to;

describe("the talk line's routes", () => {
  it("answers what she can do here at once, brain or not (#1317)", () => {
    for (const line of ["뭐 할 수 있어?", "넌 뭘 할 수 있어", "What can you do?", "何ができる？"])
      expect(to(line), line).toBe("abilities");
    expect(to("what can you do", false)).toBe("abilities");
    expect(GESTURES.abilities).toBe(ABILITIES);
    expect(to("뭐 할 수 있어? 메일 정리 좀 해 줘")).toBe("talk");
  });

  it("walks through what Eris needs at once, brain or not (#1347)", () => {
    for (const line of ["Eris 설정", "set up Eris", "Erisの設定", "设置 Eris", "Eris einrichten"])
      expect(to(line), line).toBe("setup");
    expect(to("configurer Eris", false)).toBe("setup");
    expect(GESTURES.setup).toBe(SETUP);
    expect(to("Eris 설정에서 목소리 바꿔 줘")).not.toBe("setup");
  });

  it("shows the workers directly and sends app creation to Eris for delegation", () => {
    expect(to("에리스의 하위 에이전트들을 보여줘")).toBe("helpers");
    // "Stop everything" and "resume" are the desk's at once, brain or not (JV-10).
    expect(to("전부 멈춰")).toBe("stop-all");
    expect(to("Stop everything.")).toBe("stop-all");
    expect(to("재개해")).toBe("resume-all");
    expect(to("resume everything", false)).toBe("resume-all");
    // "Undo that", "redo" and "what did you just do?" are hers at once, brain or not (JV-19).
    expect(to("되돌려")).toBe("undo");
    expect(to("Undo that.")).toBe("undo");
    expect(to("다시 해", false)).toBe("redo");
    expect(to("redo")).toBe("redo");
    expect(to("방금 뭐 했어?")).toBe("acts");
    expect(to("Show me your active subagents")).toBe("helpers");
    expect(to("Build a new app that shows today's date")).toBe("talk");
    expect(to("Show me a list of dates")).toBe("propose");
  });
  it("sends a look request to the theme studio, even one that starts with make", () => {
    for (const text of [
      "make it feel like warm paper",
      "Make the theme darker and calmer",
      "make the desk feel like a rainy café",
      "make the theme feel like a calm board",
      "I want a theme that feels like the ocean at night",
      "테마를 따뜻한 종이 느낌으로",
    ])
      expect(to(text), text).toBe("look");
  });

  it("sends make, build, show me and /make sentences to desk.propose, a look word or not", () => {
    for (const text of [
      "/make show my events this week as a board",
      "/make it feel like warm paper",
      "make a view that looks calm: the events this week as a board",
      "make a board of the week that feels calm",
      "build a table that looks clean",
      "show me a dashboard that looks like a cockpit",
      "show me my events this week",
      "make a list of my notes",
      "show this repo's issues as a board",
      "show ~/notes as a timeline",
      "show me a calendar of the releases",
    ])
      expect(to(text), text).toBe("propose");
    expect(routeOf("/make show my events this week as a board")).toEqual({
      to: "propose",
      args: { kind: "view", text: "show my events this week as a board" },
    });
  });

  it("keeps the rest for Eris's conversation, and everything but looks when desk.propose is absent", () => {
    for (const text of [
      "hello there",
      "change the theme of my React app to dark mode",
      "what theme is this?",
      "/make",
      "show my events this week",
    ])
      expect(to(text), text).toBe("talk");
    expect(to("show me my events this week", false)).toBe("talk");
    expect(to("/make a board", false)).toBe("talk");
    expect(to("make a board of the week that feels calm", false)).toBe("look");
  });

  it("sends profile and key binding sentences to desk.propose with their kind, look words and all", () => {
    expect(routeOf("make a quiet night profile with only notes and terminal")).toEqual({
      to: "propose",
      args: { kind: "profile", text: "make a quiet night profile with only notes and terminal" },
    });
    expect(routeOf("make a profile that feels like a calm evening")).toEqual({
      to: "propose",
      args: { kind: "profile", text: "make a profile that feels like a calm evening" },
    });
    expect(routeOf("bind Mod+Shift+T to open the terminal")).toEqual({
      to: "propose",
      args: { kind: "keys", text: "bind Mod+Shift+T to open the terminal" },
    });
    expect(routeOf("make shortcuts that feel quick for the four desktops")).toEqual({
      to: "propose",
      args: { kind: "keys", text: "make shortcuts that feel quick for the four desktops" },
    });
    for (const text of ["bind it", "what does bind mean to you?", "my profile is quiet", "binder"])
      expect(to(text), text).toBe("talk");
    expect(to("bind Mod+Shift+T to open the terminal", false)).toBe("talk");
  });

  it("sends a sentence about the desk's design system to its studio, before the theme", () => {
    expect(routeOf("디자인 시스템을 각지게 바꿔줘")).toEqual({ to: "design" });
    expect(routeOf("change the design system to feel calm and round")).toEqual({ to: "design" });
    expect(to("make the theme feel calm")).toBe("look");
    expect(to("make a design system for my app")).not.toBe("design");
  });
});
