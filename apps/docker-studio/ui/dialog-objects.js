// Create a volume or a network: the few fields each needs, checked before docker sees them.

import { button } from "./dom.js";
import { check, field, input, select } from "./form.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App */

/** @param {App} app */
export function openVolumeDialog(app) {
  let name = "";
  let driver = "local";
  const create = button({
    label: t("common.create"),
    icon: "plus",
    kind: "desk-btn-primary",
    onClick: async () => {
      if (await app.objects.createVolume(name.trim(), driver)) dialog.close();
    },
  });
  const dialog = app.overlay.dialog({
    title: t("volumes.create"),
    subtitle: t("volumes.dialogSub"),
    icon: "volume",
    body: [
      field(
        t("common.name"),
        input({
          placeholder: "app-data",
          label: t("common.name"),
          onInput: (v) => {
            name = v;
          },
        }),
        t("volumes.nameHint"),
      ),
      field(
        t("objects.driver"),
        select(
          [["local", "local"]],
          driver,
          (v) => {
            driver = v;
          },
          t("objects.driver"),
        ),
        t("volumes.driverHint"),
      ),
    ],
    actions: [
      button({ label: t("common.cancel"), kind: "desk-btn-quiet", onClick: () => dialog.close() }),
      create,
    ],
  });
}

/** @param {App} app */
export function openNetworkDialog(app) {
  const spec = {
    name: "",
    driver: "bridge",
    subnet: "",
    gateway: "",
    internal: false,
    attachable: false,
  };
  const create = button({
    label: t("common.create"),
    icon: "plus",
    kind: "desk-btn-primary",
    onClick: async () => {
      if (await app.objects.createNetwork({ ...spec, name: spec.name.trim() })) dialog.close();
    },
  });
  const dialog = app.overlay.dialog({
    title: t("networks.create"),
    subtitle: t("networks.dialogSub"),
    icon: "network",
    body: [
      field(
        t("common.name"),
        input({
          placeholder: "backend",
          label: t("common.name"),
          onInput: (v) => {
            spec.name = v;
          },
        }),
      ),
      field(
        t("objects.driver"),
        select(
          [
            ["bridge", t("networks.driver.bridge")],
            ["overlay", t("networks.driver.overlay")],
            ["macvlan", t("networks.driver.macvlan")],
            ["ipvlan", "ipvlan"],
          ],
          spec.driver,
          (v) => {
            spec.driver = v;
          },
          t("objects.driver"),
        ),
      ),
      field(
        t("objects.subnet"),
        input({
          placeholder: t("networks.subnetHint"),
          mono: true,
          label: t("objects.subnet"),
          onInput: (v) => {
            spec.subnet = v;
          },
        }),
      ),
      field(
        t("objects.gateway"),
        input({
          placeholder: t("networks.gatewayHint"),
          mono: true,
          label: t("objects.gateway"),
          onInput: (v) => {
            spec.gateway = v;
          },
        }),
      ),
      check(t("networks.internalCheck"), false, (on) => {
        spec.internal = on;
      }),
      check(t("networks.attachableCheck"), false, (on) => {
        spec.attachable = on;
      }),
    ],
    actions: [
      button({ label: t("common.cancel"), kind: "desk-btn-quiet", onClick: () => dialog.close() }),
      create,
    ],
  });
}
