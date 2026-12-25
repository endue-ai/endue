// @vitest-environment jsdom
// Acceptance tests of #1278 (JV-08), Settings › Phone (ADR 0645): the page is off until the person
// switches it on, and the switch shows where it listens; Pair draws the QR code from its modules
// with its end time, and a phone that pairs ends it and is listed; Remove unpairs that phone; a
// ninth phone's refusal says to remove one; the section is found in all six languages.
import {
  BridgeClient,
  browserStub,
  LANGUAGES,
  type PhoneStatus,
  StubError,
} from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { settingsText } from "./copy";
import { findSections } from "./panels";
import { mountPhoneSettings } from "./phone";
import { qrPath } from "./phone-qr";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const ID = "Zt3kQ9-x_2a";
const QR = {
  size: 21,
  rows: Array.from({ length: 21 }, (_, y) => (y === 0 ? "1".repeat(21) : `${"10".repeat(10)}1`)),
};

function mount(full = false, devices: PhoneStatus["devices"] = []) {
  const status: PhoneStatus = { enabled: false, state: "off", devices };
  const stub = browserStub({
    "phone.status": () => ({ status: structuredClone(status) }),
    "phone.setEnabled": ({ enabled }) => {
      status.enabled = enabled;
      status.state = enabled ? "listening" : "off";
      if (enabled) status.url = "http://192.168.0.12:47321/";
      else delete status.url;
      return { status: structuredClone(status) };
    },
    "phone.pair": () => {
      if (full) throw new StubError("already_exists", "eight phones are paired");
      status.pairing = {
        deviceId: ID,
        url: `http://192.168.0.12:47321/#${ID}.key`,
        qr: QR,
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      };
      return { pairing: status.pairing };
    },
    "phone.unpair": ({ deviceId }) => {
      status.devices = status.devices.filter((phone) => phone.id !== deviceId);
      return { status: structuredClone(status) };
    },
  });
  const bridge = new BridgeClient(stub);
  const section = mountPhoneSettings({ bridge, language: "en" });
  document.body.append(section.el);
  const q = <T extends Element>(key: string) => section.el.querySelector<T>(`[data-key="${key}"]`);
  const methods = () => stub.calls.map((call) => call.method);
  return { section, status, stub, q, methods };
}

afterEach(() => document.body.replaceChildren());

describe("Settings › Phone", () => {
  it("is off until switched on; the switch turns the page on and shows where it listens", async () => {
    const { section, q, methods } = mount();
    await section.ready;
    const on = q<HTMLInputElement>("phone-on") as HTMLInputElement;
    expect(on.checked).toBe(false);
    expect(q("phone-url")).toBeNull();
    expect(q<HTMLButtonElement>("phone-pair")?.disabled).toBe(true);
    on.checked = true;
    on.dispatchEvent(new Event("change"));
    await section.idle();
    expect(methods()).toContain("phone.setEnabled");
    expect(q("phone-url")?.textContent).toBe("Listening at http://192.168.0.12:47321/");
    expect(q<HTMLButtonElement>("phone-pair")?.disabled).toBe(false);
  });

  it("Pair draws the QR code from its modules and its end; a phone that pairs ends it", async () => {
    const { section, status, stub, q } = mount();
    await section.ready;
    (q("phone-on") as HTMLInputElement).click();
    await section.idle();
    (q("phone-pair") as HTMLButtonElement).click();
    await section.idle();
    const svg = q<SVGSVGElement>("phone-qr");
    expect(svg?.getAttribute("viewBox")).toBe("0 0 29 29");
    expect(svg?.getAttribute("aria-label")).toBe("QR code that pairs a phone");
    expect(svg?.querySelector("path")?.getAttribute("d")).toBe(qrPath(QR));
    expect(q("phone-pairing")?.textContent).toMatch(/^Scan it with the phone's camera before /);
    // While a code waits, a second one is not offered.
    expect(q<HTMLButtonElement>("phone-pair")?.disabled).toBe(true);
    // The phone scans it: the code goes and the phone is listed, open.
    delete status.pairing;
    status.devices = [
      { id: ID, name: "iPhone · Safari", pairedAt: new Date().toISOString(), open: true },
    ];
    stub.emit({ event: "phone.changed", data: { paired: ID } });
    await settle();
    await section.idle();
    await settle();
    expect(q("phone-qr")).toBeNull();
    const listed = section.el.querySelector(`[data-phone="${ID}"]`);
    expect(listed?.textContent).toContain("iPhone · Safari");
    expect(listed?.textContent).toContain("Page open now");
    expect(section.el.querySelector('[role="status"]')?.textContent).toBe(
      "iPhone · Safari is paired.",
    );
  });

  it("Remove unpairs that phone, and an empty list says so", async () => {
    const { section, q, stub } = mount(false, [
      {
        id: ID,
        name: "Pixel · Chrome",
        pairedAt: "2026-12-12T09:00:00Z",
        seenAt: "2026-12-12T09:30:00Z",
        open: false,
      },
    ]);
    await section.ready;
    const remove = q<HTMLButtonElement>(`phone-remove-${ID}`) as HTMLButtonElement;
    expect(remove.getAttribute("aria-label")).toBe("Remove Pixel · Chrome");
    expect(section.el.querySelector(`[data-phone="${ID}"]`)?.textContent).toContain("last seen");
    remove.click();
    await section.idle();
    const unpair = stub.calls.find((call) => call.method === "phone.unpair");
    expect(unpair?.params).toEqual({ deviceId: ID });
    expect(q("phone-devices")?.textContent).toBe("No phone is paired yet.");
  });

  it("a ninth phone's refusal says to remove one", async () => {
    const { section, q } = mount(true);
    await section.ready;
    (q("phone-on") as HTMLInputElement).click();
    await section.idle();
    (q("phone-pair") as HTMLButtonElement).click();
    await section.idle();
    expect(section.el.querySelector('[role="alert"]')?.textContent).toBe(
      "Eight phones are paired. Remove one to pair another.",
    );
  });

  it("is found by its words in all six languages", () => {
    expect(findSections("phone")).toContain("connections");
    expect(findSections("qr")).toContain("connections");
    for (const lang of LANGUAGES) {
      const word = settingsText(lang, "phone.title").toLowerCase();
      expect(findSections(word)).toContain("connections");
    }
  });
});

describe("the pairing code's path", () => {
  it("draws each run of dark modules once, inside the quiet zone", () => {
    expect(qrPath({ size: 3, rows: ["110", "000", "011"] })).toBe("M4 4h2v1h-2zM5 6h2v1h-2z");
  });
});
