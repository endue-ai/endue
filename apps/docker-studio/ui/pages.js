// Which page draws which section or object: the studio asks this table by the section's id, or by
// the kind of the object opened.

import { button, h, icon } from "./dom.js";
import { createBuildsPage } from "./view-builds.js";
import { createCompose } from "./view-compose.js";
import { createContainerPage } from "./view-container.js";
import { createContainers } from "./view-containers.js";
import { createContexts } from "./view-contexts.js";
import { createDashboard } from "./view-dashboard.js";
import { createHub } from "./view-hub.js";
import { createImagePage } from "./view-image.js";
import { createImages } from "./view-images.js";
import { createNetworkPage } from "./view-network.js";
import { createNetworks } from "./view-networks.js";
import { createVolumePage } from "./view-objects.js";
import { createSettings } from "./view-settings.js";
import { createStackPage } from "./view-stack.js";
import { createVolumes } from "./view-volumes.js";
import { t } from "./words.js";

/**
 * A page the studio does not have, or an object of a kind it no longer opens (a page kept from an
 * older version): says that it is not here and offers the way back (DV-24).
 * @param {{ go(id: string): void }} app
 */
const missing = (app) => ({
  element: h(
    "div.page.empty-page",
    null,
    h("div.empty-art", null, icon("container", 40)),
    h("h2", null, t("shell.notFound")),
    h("p", null, t("shell.notFoundText")),
    button({
      label: t("shell.toDashboard"),
      icon: "arrowLeft",
      kind: "desk-btn-primary",
      onClick: () => app.go("dashboard"),
    }),
  ),
  title: t("shell.notFound"),
  update() {},
});

/** @type {Record<string, (app: any, target?: any, kept?: any) => any>} */
export const PAGES = {
  dashboard: createDashboard,
  containers: createContainers,
  images: createImages,
  volumes: createVolumes,
  networks: createNetworks,
  compose: createCompose,
  builds: createBuildsPage,
  hub: createHub,
  contexts: createContexts,
  settings: createSettings,
  container: createContainerPage,
  image: createImagePage,
  project: createStackPage,
  volume: createVolumePage,
  network: createNetworkPage,
  missing,
};
