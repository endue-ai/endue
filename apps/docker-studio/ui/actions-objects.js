// What changes volumes and networks: create, remove (asked first, the containers that use one
// named), remove every unused one, and connect or disconnect a container.

import { h } from "./dom.js";
import { errorText } from "./errors.js";
import { bytes } from "./format.js";
import { volumeUse } from "./model.js";
import { objectRef } from "./refs.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").App} App @typedef {import("./parse.js").Volume} Volume @typedef {import("./parse.js").Network} Network */

/** @param {App} app */
export function createObjectActions(app) {
  const say = (/** @type {unknown} */ error) => app.toast(errorText(error), "danger");
  const reload = (/** @type {...string} */ ...names) => {
    for (const name of names) void app.engine.load(/** @type {any} */ (name));
  };

  const removeVolumes = async (/** @type {Volume[]} */ list, reviewed = false) => {
    if (!list.length) return false;
    const use = volumeUse(app.store.state.containers);
    const used = list.filter((v) => use.has(v.name));
    const size = list.reduce((s, v) => s + (app.store.state.volumeSizes.get(v.name) ?? 0), 0);
    if (!reviewed) {
      const yes = await app.overlay.confirm({
        title:
          list.length === 1
            ? t("act.removeVolumeTitle", { name: list[0]?.name ?? "" })
            : t("act.removeVolumesTitle", { count: list.length }),
        text: t(
          used.length === 0
            ? size
              ? "act.volumeGoneSize"
              : "act.volumeGone"
            : used.length === 1
              ? size
                ? "act.volumeGoneSizeUsedOne"
                : "act.volumeGoneUsedOne"
              : size
                ? "act.volumeGoneSizeUsed"
                : "act.volumeGoneUsed",
          { size: bytes(size), used: used.length },
        ),
        ok: t("act.deleteForGood"),
        danger: true,
      });
      if (!yes) return false;
    }
    try {
      await app.docker(["volume", "rm", "--", ...list.map((v) => objectRef(v.name, "The volume"))]);
      app.toast(
        list.length === 1
          ? t("act.removed", { name: list[0]?.name ?? "" })
          : t("act.removedVolumes", { count: list.length }),
        "success",
      );
      return true;
    } catch (error) {
      say(error);
      return false;
    } finally {
      reload("volumes", "disk");
    }
  };

  const pruneVolumes = async () => {
    const use = volumeUse(app.store.state.containers);
    const unused = app.store.state.volumes.filter((v) => !use.has(v.name));
    if (!unused.length) return app.toast(t("act.volumesAllUsed"), "info");
    const yes = await app.overlay.confirm({
      title: t("act.pruneVolumesTitle", { count: unused.length }),
      text: t("act.pruneVolumesText"),
      ok: t("act.deleteForGood"),
      danger: true,
      detail: h(
        "ul.confirm-list",
        null,
        unused
          .slice(0, 12)
          .map((v) =>
            h(
              "li",
              null,
              h(
                "span",
                null,
                v.anonymous ? t("act.anonymous", { name: `${v.name.slice(0, 12)}…` }) : v.name,
              ),
              h("small", null, bytes(app.store.state.volumeSizes.get(v.name) ?? 0)),
            ),
          ),
      ),
    });
    if (!yes) return;
    try {
      await app.docker(["volume", "prune", "--all", "--force"], { timeoutMs: 0 });
      app.toast(t("act.prunedVolumes"), "success");
    } catch (error) {
      say(error);
    } finally {
      reload("volumes", "disk");
    }
  };

  const createVolume = async (
    /** @type {string} */ name,
    /** @type {string} */ driver = "local",
  ) => {
    try {
      await app.docker([
        "volume",
        "create",
        "--driver",
        objectRef(driver, "The driver"),
        "--",
        objectRef(name, "The volume"),
      ]);
      app.toast(t("act.createdVolume", { name }), "success");
      reload("volumes");
      return true;
    } catch (error) {
      say(error);
      return false;
    }
  };

  const removeNetworks = async (/** @type {Network[]} */ list, reviewed = false) => {
    const mine = list.filter((n) => !n.builtin);
    if (!mine.length) return false;
    if (!reviewed) {
      const yes = await app.overlay.confirm({
        title:
          mine.length === 1
            ? t("act.removeNetworkTitle", { name: mine[0]?.name ?? "" })
            : t("act.removeNetworksTitle", { count: mine.length }),
        text: t(mine.some((n) => n.members.length) ? "act.networkBusy" : "act.networkGone"),
        ok: t("common.remove"),
        danger: true,
      });
      if (!yes) return false;
    }
    try {
      await app.docker([
        "network",
        "rm",
        "--",
        ...mine.map((n) => objectRef(n.name, "The network")),
      ]);
      app.toast(
        mine.length === 1
          ? t("act.removed", { name: mine[0]?.name ?? "" })
          : t("act.removedNetworks", { count: mine.length }),
        "success",
      );
      return true;
    } catch (error) {
      say(error);
      return false;
    } finally {
      reload("networks");
    }
  };

  const pruneNetworks = async () => {
    const unused = app.store.state.networks.filter((n) => !n.builtin && n.members.length === 0);
    if (!unused.length) return app.toast(t("act.networksAllUsed"), "info");
    const yes = await app.overlay.confirm({
      title: t("act.pruneNetworksTitle", { count: unused.length }),
      text: unused.map((n) => n.name).join(", "),
      ok: t("act.removeUnused"),
      danger: true,
    });
    if (!yes) return;
    try {
      await app.docker(["network", "prune", "--force"]);
      app.toast(t("act.prunedNetworks"), "success");
    } catch (error) {
      say(error);
    } finally {
      reload("networks");
    }
  };

  /** @param {{ name: string, driver: string, subnet: string, gateway: string, internal: boolean, attachable: boolean }} spec */
  const createNetwork = async (spec) => {
    const args = ["network", "create", "--driver", objectRef(spec.driver, "The driver")];
    if (spec.subnet.trim()) {
      if (!/^[\d.]+\/\d{1,2}$|^[0-9a-fA-F:]+\/\d{1,3}$/.test(spec.subnet.trim())) {
        say(t("act.badSubnet", { subnet: spec.subnet }));
        return false;
      }
      args.push("--subnet", spec.subnet.trim());
    }
    if (spec.gateway.trim()) args.push("--gateway", spec.gateway.trim());
    if (spec.internal) args.push("--internal");
    if (spec.attachable) args.push("--attachable");
    try {
      await app.docker([...args, "--", objectRef(spec.name, "The network")]);
      app.toast(t("act.createdNetwork", { name: spec.name }), "success");
      reload("networks");
      return true;
    } catch (error) {
      say(error);
      return false;
    }
  };

  const connect = async (
    /** @type {"connect" | "disconnect"} */ verb,
    /** @type {string} */ network,
    /** @type {string} */ container,
  ) => {
    try {
      await app.docker([
        "network",
        verb,
        "--",
        objectRef(network, "The network"),
        objectRef(container),
      ]);
      app.toast(
        t(verb === "connect" ? "act.connected" : "act.disconnected", { container, network }),
        "success",
      );
      return true;
    } catch (error) {
      say(error);
      return false;
    } finally {
      reload("networks", "containers");
    }
  };

  return {
    removeVolumes,
    pruneVolumes,
    createVolume,
    removeNetworks,
    pruneNetworks,
    createNetwork,
    connect,
  };
}
