import { containsPoint, layoutScene, openingPitch, openingYaw } from "./scene-geometry.js";
import { paintScene, scenePalette } from "./scene-paint.js";

const shortNames = { usb: "map.usb", sensors: "map.sensors", apps: "map.apps" };
const turnStep = Math.PI / 12;

export function mountScene(doc, { local, select, t }) {
  const win = doc.defaultView;
  const get = (id) => doc.getElementById(id);
  const stage = get("spatial-scene");
  const canvas = stage.querySelector("canvas");
  const labels = get("scene-nodes");
  const topButton = get("top-view");
  const forcedColors = win.matchMedia?.("(forced-colors: active)");
  const reducedMotion = win.matchMedia?.("(prefers-reduced-motion: reduce)");
  const buttons = new Map();
  const events = new win.AbortController();
  let nodes = [];
  let targets = [];
  let active;
  let hovered;
  let available = false;
  let yaw = openingYaw;
  let pitch = openingPitch;
  let top = false;
  let transition;
  let frame;
  let drag;

  function paint(now) {
    frame = undefined;
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height || !nodes.length) return;
    if (transition) {
      const time = motionReduced()
        ? 1
        : Math.max(0, Math.min(1, (now - transition.start) / transition.duration));
      const eased = 1 - (1 - time) ** 3;
      yaw = transition.fromYaw + (transition.yaw - transition.fromYaw) * eased;
      pitch = transition.fromPitch + (transition.pitch - transition.fromPitch) * eased;
      if (time === 1) transition = undefined;
      else repaint();
    }
    const sizes = nodes.map((node) => {
      const { button } = buttons.get(node.id);
      return { width: button.offsetWidth, height: button.offsetHeight };
    });
    const layers = layoutScene(nodes, width, height, yaw, pitch, sizes);
    for (const { node, label } of layers) {
      const { button } = buttons.get(node.id);
      button.style.left = `${label.x}px`;
      button.style.top = `${label.y}px`;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const ratio = Math.min(win.devicePixelRatio || 1, 2);
    if (
      canvas.width !== Math.round(width * ratio) ||
      canvas.height !== Math.round(height * ratio)
    ) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const palette = scenePalette(win, stage, forcedColors?.matches);
    targets = paintScene(ctx, layers, width, height, active, hovered, palette);
  }

  function repaint() {
    if (frame === undefined) frame = win.requestAnimationFrame(paint);
  }

  function motionReduced() {
    const motion = doc.documentElement.dataset.motion;
    return motion ? motion === "reduce" : reducedMotion?.matches;
  }

  function moveCamera(nextYaw, nextPitch, animate = true) {
    const duration =
      animate && !motionReduced()
        ? Number.parseFloat(win.getComputedStyle(stage).getPropertyValue("--desk-motion-base"))
        : 0;
    if (duration > 0) {
      transition = {
        fromYaw: yaw,
        fromPitch: pitch,
        yaw: nextYaw,
        pitch: nextPitch,
        start: win.performance.now(),
        duration,
      };
    } else {
      transition = undefined;
      yaw = nextYaw;
      pitch = nextPitch;
    }
    repaint();
  }

  function turn(radians) {
    moveCamera((transition?.yaw ?? yaw) + radians, top ? 1 : openingPitch);
  }

  function setTop(value, nextYaw = transition?.yaw ?? yaw) {
    top = value;
    topButton.setAttribute("aria-pressed", String(top));
    moveCamera(nextYaw, top ? 1 : openingPitch);
  }

  function pointAt(event) {
    const rect = stage.getBoundingClientRect();
    const x = event.clientX - rect.left - stage.clientLeft;
    const y = event.clientY - rect.top - stage.clientTop;
    return targets.find(
      (layer) => containsPoint(layer.face, x, y) || containsPoint(layer.base, x, y),
    )?.node.id;
  }

  function highlight(id) {
    if (hovered === id) return;
    hovered = id;
    stage.toggleAttribute("data-over-node", Boolean(id));
    repaint();
  }

  const listen = (element, type, handler) =>
    element.addEventListener(type, handler, { signal: events.signal });

  listen(topButton, "click", () => setTop(!top));
  listen(get("fit-map"), "click", () => {
    const delta = Math.atan2(Math.sin(openingYaw - yaw), Math.cos(openingYaw - yaw));
    setTop(false, Math.abs(delta) < 0.000001 ? openingYaw : yaw + delta);
  });
  listen(get("rotate-left"), "click", () => turn(-turnStep));
  listen(get("rotate-right"), "click", () => turn(turnStep));
  listen(stage, "keydown", (event) => {
    if (event.target !== stage || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    turn(event.key === "ArrowLeft" ? -turnStep : turnStep);
  });
  listen(stage, "pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0 || event.target.closest("button")) return;
    drag = { pointer: event.pointerId, x: event.clientX, moved: false };
    stage.setPointerCapture(event.pointerId);
  });
  listen(stage, "pointermove", (event) => {
    if (drag?.pointer !== event.pointerId) {
      if (event.pointerType === "mouse" && available) {
        highlight(event.target.closest("[data-map-node]")?.dataset.mapNode ?? pointAt(event));
      }
      return;
    }
    const delta = event.clientX - drag.x;
    if (!drag.moved && Math.abs(delta) < 4) return;
    drag.moved = true;
    highlight(undefined);
    moveCamera(yaw + (delta / stage.clientWidth) * Math.PI, top ? 1 : openingPitch, false);
    drag.x = event.clientX;
  });
  listen(stage, "pointerup", (event) => {
    if (!available || drag?.pointer !== event.pointerId || drag.moved) return;
    const button = buttons.get(pointAt(event))?.button;
    button?.focus({ preventScroll: true });
    button?.click();
  });
  listen(stage, "pointerleave", () => highlight(undefined));
  listen(stage, "lostpointercapture", () => {
    drag = undefined;
  });
  forcedColors?.addEventListener("change", repaint, { signal: events.signal });
  reducedMotion?.addEventListener("change", repaint, { signal: events.signal });
  const observer = win.ResizeObserver ? new win.ResizeObserver(repaint) : null;
  observer?.observe(stage);

  function makeLabel(id) {
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "desk-btn map-node";
    button.dataset.mapNode = id;
    button.setAttribute("aria-controls", "details");
    const label = doc.createElement("span");
    label.className = "node-label";
    const count = doc.createElement("span");
    count.className = "count";
    button.append(label, count);
    labels.append(button);
    button.onclick = () => select(id);
    return { button, label, count };
  }

  return {
    draw(root, selection, availableSnapshot = true) {
      available = availableSnapshot;
      active = selection;
      nodes = [root, ...root.children];
      const ids = new Set(nodes.map((node) => node.id));
      for (const [id, { button }] of buttons) {
        if (ids.has(id)) continue;
        button.remove();
        buttons.delete(id);
      }
      for (const node of nodes) {
        const parts = buttons.get(node.id) ?? makeLabel(node.id);
        buttons.set(node.id, parts);
        const key = node.id === "computer" ? "group.computer" : shortNames[node.id];
        parts.button.disabled = !available;
        parts.label.textContent = key ? t(key) : local(node.label);
        parts.button.title = local(node.label);
        parts.button.setAttribute("aria-current", String(node.id === active));
        parts.count.textContent =
          available && node.id !== "computer" ? String(node.children.length) : "";
      }
      stage.setAttribute("aria-label", t("view.scene"));
      labels.setAttribute("aria-label", t("view.groups"));
      get("scene-hint").textContent = t("view.hint");
      get("camera").setAttribute("aria-label", t("view.camera"));
      topButton.textContent = t("view.top");
      get("fit-map").textContent = t("view.fit");
      for (const side of ["left", "right"]) {
        const button = get(`rotate-${side}`);
        button.title = t(`view.${side}`);
        button.setAttribute("aria-label", button.title);
      }
      repaint();
    },
    repaint,
    dispose() {
      events.abort();
      observer?.disconnect();
      win.cancelAnimationFrame(frame);
      for (const { button } of buttons.values()) button.onclick = null;
    },
  };
}
