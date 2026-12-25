// @vitest-environment jsdom
import { expect, it } from "vitest";
import { projectionOf } from "../ui/geo.js";
import { graphicsFor } from "./graphics";
import { $, createDisk, mount } from "./harness";
import { inUse } from "./places-fixtures";

const press = (type: string, x: number, y: number) =>
  $("#globe-box").dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));

it("home is picked once on the globe or by city name and kept in endue.traffic.home", async () => {
  const disk = createDisk();
  const { graphics } = graphicsFor("flat");
  const window = await mount({ disk, store: { places: inUse(disk) }, graphics });
  await window.stage.globe.ready;
  await window.drawFrames(2);

  // Until home is picked, the arcs start at the near pole and a sentence asks for it.
  expect($("#home").hidden).toBe(false);
  expect(window.stage.globe.scene().home).toEqual({ lon: 0, lat: 90, picked: false });

  // By a city's name: the list offers the cities so called, each with its country.
  const city = $<HTMLInputElement>("#home-city");
  const cities = () => [...document.querySelectorAll<HTMLElement>('#home-form [role="option"]')];
  const type = (text: string) => {
    city.value = text;
    city.dispatchEvent(new InputEvent("input"));
  };
  type("Wellin");
  expect(cities().map((row) => row.textContent)).toContain("WellingtonNew Zealand");
  city.value = "Nowhere-at-all";
  $("#home-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await window.settle();
  expect($("#home-note").textContent).toBe(
    "No city called Nowhere-at-all is known. Try another name, or pick the place on the globe.",
  );
  expect(window.settings.home).toBeUndefined();
  city.value = "Wellington";
  $("#home-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await window.settle();
  const wellington = window.settings.home as { lat: number; lon: number; label: string };
  expect(wellington.label).toBe("Wellington, New Zealand");
  expect(wellington.lat).toBeCloseTo(-41.3, 0);
  expect(wellington.lon).toBeCloseTo(174.8, 0);
  expect($("#home").hidden).toBe(true);
  expect($("#home-said p").textContent).toBe("Arcs start at Wellington, New Zealand.");
  expect(window.stage.globe.scene().home).toEqual({
    lon: wellington.lon,
    lat: wellington.lat,
    picked: true,
  });

  // On the globe: Change, Pick on the globe, one click near Seoul. A second click picks nothing.
  $("#home-said button").click();
  expect($("#home").hidden).toBe(false);
  $('[data-act="home-pick"]').click();
  const at = (lon: number, lat: number) =>
    projectionOf("flat", window.stage.globe.look, 640, 480).point(lon, lat);
  const [x, y] = at(127.0, 37.6);
  press("pointerdown", x, y);
  press("pointerup", x, y);
  await window.settle();
  const seoul = window.settings.home as { lat: number; lon: number; label: string };
  expect(seoul.label).toBe("Seoul, South Korea");
  expect($("#home-said p").textContent).toBe("Arcs start at Seoul, South Korea.");
  const [x2, y2] = at(2.35, 48.86);
  press("pointerdown", x2, y2);
  press("pointerup", x2, y2);
  await window.settle();
  expect(window.settings.home).toBe(seoul);

  // Nothing went out to find it.
  expect(window.calls.filter((method) => method.startsWith("net."))).toEqual([]);
  window.close();

  // Kept: the next window starts from it, with no sentence.
  const again = await mount({
    disk,
    store: { places: inUse(disk) },
    settings: { home: seoul },
    graphics,
  });
  await again.stage.globe.ready;
  expect($("#home").hidden).toBe(true);
  expect(again.stage.globe.scene().home).toEqual({ lon: seoul.lon, lat: seoul.lat, picked: true });
  expect(again.calls.filter((method) => method.startsWith("net."))).toEqual([]);
  again.close();
});

it("of two cities with one name, here is the one taken from the list", async () => {
  const window = await mount();
  await window.settle();
  const city = $<HTMLInputElement>("#home-city");
  city.value = "Valencia";
  city.dispatchEvent(new InputEvent("input"));
  const rows = [...document.querySelectorAll<HTMLElement>('#home-form [role="option"]')];
  expect(rows.map((row) => row.textContent)).toEqual(["ValenciaVenezuela", "ValenciaSpain"]);
  rows[1]?.click();
  expect(city.value).toBe("Valencia");
  $("#home-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await window.settle();
  expect(window.settings.home).toMatchObject({ label: "Valencia, Spain" });
  window.close();
});
