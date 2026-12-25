// The map on the page: the deck, the cells as buttons, the lines and their names, drawn for the
// size the stage has. Choosing an item or a path only marks what is drawn.
import { h, join, s, shapes } from "./dom.js";
import { frame, frameUnder, NAME, nameAbove, outsideBox, outsideParts } from "./frame.js";
import { camera, distance, hexagon, hull, LATTICE, RISE, rounded } from "./geometry.js";
import { glyph } from "./glyphs.js";
import { DECK, deck, layout, SIZE } from "./layout.js";
import { msg } from "./model.js";
import { block, object, shadow, tile } from "./objects.js";
import { placeTags } from "./tags.js";

/** Uses that may share one name, and that name when they differ. */
const SHARED = [
  ["use.httpsMixed", "use.https", "use.network"],
  ["use.readWrite", "use.read", "use.write"],
];

/** Below this height, a cell has room for one line of a name. */
const LOW = 57;

const px = (value) => `${Math.round(value * 10) / 10}px`;
const place = ({ left, top, width, height }) =>
  `left:${px(left)};top:${px(top)};width:${px(width)};height:${px(height)}`;

/** A line with an open start, and an arrowhead for a use. */
function stroke(doc, name, points, { start, head }) {
  const parts = [];
  let line = points;
  if (head) {
    const tip = points.at(-1);
    const from = points.findLast((point) => distance(point, tip) > 9) ?? points[0];
    const angle = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
    const back = (length, side) => [
      tip[0] - length * Math.cos(angle) - side * Math.sin(angle),
      tip[1] - length * Math.sin(angle) + side * Math.cos(angle),
    ];
    line = [...points.filter((point) => distance(point, tip) > 8), back(8, 0)];
    parts.push(
      s(doc, "polygon", { class: "head", points: join([tip, back(12, 5), back(12, -5)]) }),
    );
  }
  parts.unshift(s(doc, "polyline", { class: "line", points: join(line) }));
  if (start) {
    const [cx, cy] = points[0].map((value) => value.toFixed(1));
    parts.push(s(doc, "circle", { class: "start", cx, cy, r: 3.5 }));
  }
  return s(doc, "g", name, ...parts);
}

/**
 * @param {Document} doc @param {HTMLElement} stage
 * @param {{say: (label: any) => string, choose: (node: string, spot: string) => void,
 *   panelSize: () => {width: number, height: number}}} page
 *   `panelSize` is the room the panel takes when it floats over the map.
 */
export function mountMap(doc, stage, { say, choose, panelSize }) {
  const scene = h(doc, "div", { id: "scene", role: "group" });
  const board = stage.parentElement;
  stage.replaceChildren(scene);
  let map;
  let laid;
  let drawn;
  let chosen = {};
  let widths;

  function ground(at) {
    const onFloor = (points) => join(points.map(([x, z]) => at(x, 0, z)));
    const cells = laid.nodes.filter((node) => node.kind !== "outside");
    const body = block(at, rounded(deck, 56, 8), -DECK.height, 0);
    return [
      s(doc, "g", { class: "deck" }, ...shapes(doc, body)),
      ...LATTICE.map(([x, z]) => rounded(hexagon(x, z, 81.6), 7, 2).points).map((points) =>
        s(doc, "polygon", { class: "lattice", points: onFloor(points) }),
      ),
      ...cells.map((node) => s(doc, "polygon", { class: "cast", points: shadow(at, node) })),
      ...laid.members.map((line) => s(doc, "polyline", { class: "member", points: onFloor(line) })),
    ];
  }

  function spot(node, view) {
    const { scale, tilt } = view;
    const here = camera({ x: 0, y: 0, scale, tilt });
    const [x, y] = camera(view)(node.x, 0, node.z);
    const lift = node.height * RISE * scale;
    const half = [node.radius * Math.cos(Math.PI / 6) * scale, node.radius * tilt * scale];
    const box =
      node.kind === "outside"
        ? outsideBox(node, scale, tilt)
        : { left: 3 - half[0], right: half[0] - 3, top: -half[1] - lift, bottom: half[1] - lift };
    const art = s(
      doc,
      "svg",
      { class: "art", style: `left:${px(-box.left)};top:${px(-box.top)}`, "aria-hidden": "true" },
      s(doc, "g", { class: "tile" }, ...shapes(doc, tile(here, node))),
    );
    if (node.kind === "mac" || node.kind === "outside") {
      const drawn = shapes(doc, object(here, node.icon, node.height));
      art.append(s(doc, "g", { class: "object" }, ...drawn));
    }
    const label = say(node.label);
    const note = node.sub === undefined ? "" : say(node.sub);
    const icon = node.kind === "hub" || node.kind === "cell" ? glyph(doc, node.icon) : undefined;
    const letter = !icon && node.kind === "cell" && [...label][0]?.toUpperCase();
    icon?.setAttribute("aria-hidden", "true");
    const button = h(
      doc,
      "button",
      {
        type: "button",
        class: "desk-btn desk-btn-quiet spot",
        "data-spot": node.id,
        "data-kind": node.kind,
        "data-name": node.kind === "outside" && nameAbove(node) ? "above" : undefined,
        title: [label, !node.short && note].filter(Boolean).join(", "),
        style: `${place({
          left: x + box.left,
          top: y + box.top,
          width: box.right - box.left,
          height: box.bottom - box.top,
        })};z-index:${Math.round(1500 - node.z)}`,
      },
      art,
      icon,
      letter && h(doc, "span", { class: "letter", "aria-hidden": "true" }, letter),
      h(doc, "span", { class: "name" }, say(node.short ?? node.label)),
      note && h(doc, "span", { class: "note" }, note),
    );
    button.onclick = () => choose(node.node, node.id);
    return button;
  }

  /** The lines' names: one for uses of a kind and path that start or end at the same place. */
  function names(lines) {
    const groups = [];
    for (const { uses, points } of lines)
      for (const { path, from, to, label } of uses) {
        const [kind = label.message] = SHARED.find((all) => all.includes(label.message)) ?? [];
        const own = { path, kind, label, ends: [`from ${from}`, `to ${to}`], lines: [points] };
        const same = groups.filter(
          (it) => it.path === path && it.kind === kind && it.ends.some((e) => own.ends.includes(e)),
        );
        const [first, ...rest] = [...same, own];
        for (const { label, ends, lines } of rest) {
          if (first.label.message !== label.message) first.label = msg(kind);
          first.ends.push(...ends);
          first.lines.push(...lines);
        }
        if (first === own) groups.push(own);
        for (const it of same.slice(1)) groups.splice(groups.indexOf(it), 1);
      }
    return groups.map(({ path, label, lines }) => {
      const number = map.paths.findIndex((it) => it.id === path) + 1;
      const el = h(
        doc,
        "span",
        { class: "tag", "data-path": path, "aria-hidden": "true" },
        h(doc, "span", { class: "number" }, String(number)),
        h(doc, "span", { class: "words" }, say(label)),
      );
      return { el, lines };
    });
  }

  /** Put the names that are shown beside their lines, whatever else is hidden. */
  function placeNames() {
    const { tags, lines, scene: around } = drawn;
    const shown = tags.filter(({ el }) => !el.hasAttribute("data-off"));
    const on = ({ uses }) => !chosen.path || uses.some((use) => use.path === chosen.path);
    for (const { el } of shown) el.removeAttribute("data-short");
    const boxes = placeTags(
      shown.map(({ el, lines }) => {
        const height = el.offsetHeight || 22;
        // The number is in a circle.
        const width = el.offsetWidth || 34 + el.textContent.length * 9;
        return { lines, width, height, short: height };
      }),
      { ...around, lines: lines.filter(on).map(({ points }) => points) },
    );
    for (const [i, { el }] of shown.entries()) {
      const { left, top, short } = boxes[i];
      el.setAttribute("style", `left:${px(left)};top:${px(top)}`);
      el.toggleAttribute("data-short", short);
    }
    drawn.path = chosen.path;
  }

  function screenShapes(at, view) {
    const cells = laid.nodes.filter((node) => node.kind !== "outside");
    return {
      cells: cells.map(({ x, z, radius, height }) =>
        hull(hexagon(x, z, radius).flatMap(([cx, cz]) => [at(cx, 0, cz), at(cx, height, cz)])),
      ),
      boxes: laid.nodes
        .filter((node) => node.kind === "outside")
        .flatMap((node) => {
          const [x, y] = at(node.x, 0, node.z);
          return outsideParts(node, view.scale, view.tilt).map(({ left, top, right, bottom }) => ({
            left: x + left,
            top: y + top,
            right: x + right,
            bottom: y + bottom,
          }));
        }),
      thin: laid.members.map((line) => line.map(([x, z]) => at(x, 0, z))),
    };
  }

  /**
   * The camera, and the corner the panel covers. Where it would cover part of the map it stands
   * below. If that would make the map much smaller, the map keeps the window and the page scrolls.
   */
  function look() {
    board.toggleAttribute("data-docked", false);
    stage.style.height = "";
    const height = stage.clientHeight;
    const size = panelSize();
    const floating = frameUnder(laid.nodes, { width: stage.clientWidth, height }, size);
    if (floating) {
      const { width: right, height: bottom } = floating;
      return [floating, { left: right - size.width, top: bottom - size.height, right, bottom }];
    }
    board.toggleAttribute("data-docked", true);
    const below = board.querySelector("#panel").offsetHeight;
    const [whole, shared] = [height, height - below].map((room) => {
      stage.style.height = px(room);
      return frame(laid.nodes, { width: stage.clientWidth, height: room });
    });
    const fits = shared.height <= height - below && shared.scale > whole.scale * 0.92;
    const view = fits ? shared : whole;
    stage.style.height = px(view.height);
    return [view];
  }

  function draw() {
    if (!map || !stage.clientWidth) return;
    const held = scene.contains(doc.activeElement) && doc.activeElement.dataset.spot;
    const [view, panel] = look();
    const at = camera(view);
    const size = `width:${px(view.width)};height:${px(view.height)}`;
    const layer = (name, ...children) =>
      s(doc, "svg", { class: name, "aria-hidden": "true", style: size }, ...children);

    const onDeck = [];
    const over = [];
    const pathsOf = (uses) => [...new Set(uses.map((use) => use.path))].join(" ");
    const lines = laid.lines.map(({ from, to, uses, deck: low, over: high }) => {
      const [first, last] = [low, high].map((part) => part.map((point) => at(...point)));
      const head = uses.length > 0;
      const name = { class: head ? "use" : "link", "data-path": pathsOf(uses) };
      if (first.length)
        onDeck.push(stroke(doc, name, first, { start: true, head: head && !last.length }));
      if (last.length) over.push(stroke(doc, name, last, { start: !first.length, head }));
      return { from, to, uses, points: [...first, ...last] };
    });
    for (const { id, x, z } of laid.gates) {
      const [cx, cy] = at(x, 0, z).map((value) => value.toFixed(1));
      const paths = pathsOf(lines.flatMap(({ to, uses }) => (to === id ? uses : [])));
      over.push(s(doc, "ellipse", { class: "gate", cx, cy, rx: 6, ry: 3.8, "data-path": paths }));
    }

    const groups = [
      [map.mac.id, map.mac.label, [map.mac.id]],
      ...map.branches.map(({ id, label, cells }) => [
        id,
        label,
        [`hub.${id}`, ...cells.map((cell) => cell.id)],
      ]),
      ["outside", { message: "map.outside" }, map.outside.map((thing) => thing.id)],
    ];
    const byId = new Map(laid.nodes.map((node) => [node.id, node]));
    const tags = names(lines);
    const edge = at(0, -DECK.height, deck[4][1]);
    scene.setAttribute("style", `${size};--scale:${view.scale.toFixed(3)}`);
    scene.toggleAttribute("data-low", 2 * SIZE.cell.radius * view.tilt * view.scale < LOW);
    scene.setAttribute("aria-label", say({ message: "map.title" }));
    scene.replaceChildren(
      layer("ground", ...ground(at), ...onDeck),
      ...groups
        .filter(([, , ids]) => ids.length)
        .map(([, label, ids]) =>
          h(
            doc,
            "div",
            { role: "group", "aria-label": say(label) },
            ids.map((id) => spot(byId.get(id), view)),
          ),
        ),
      layer("over", ...over),
      h(
        doc,
        "p",
        { class: "edge-note", style: `left:${px(edge[0])};top:${px(edge[1] + NAME.gap)}` },
        say({ message: "map.edge" }),
      ),
      ...tags.map(({ el }) => el),
    );
    const around = { ...screenShapes(at, view), width: view.width, height: view.height };
    if (panel) around.boxes.push(panel);
    drawn = { tags, lines, scene: around, path: null };
    mark(chosen);
    if (held) find(held)?.focus({ preventScroll: true });
    // A map wider than the window starts at this Mac, and stays where the reader moved it.
    const now = `${view.width} ${stage.clientWidth}`;
    if (now !== widths) stage.scrollLeft = view.x - stage.clientWidth / 2;
    widths = now;
  }

  const find = (id) =>
    [...scene.querySelectorAll("[data-spot]")].find((b) => b.dataset.spot === id);

  /** Show what is chosen: one item, and all the paths or one of them. */
  function mark({ spot: id, path }) {
    chosen = { spot: id, path };
    if (!drawn) return;
    const steps = new Set(
      drawn.lines
        .filter(({ uses }) => path && uses.some((use) => use.path === path))
        .flatMap(({ from, to }) => [from, to]),
    );
    for (const button of scene.querySelectorAll("[data-spot]")) {
      button.setAttribute("aria-pressed", String(button.dataset.spot === id));
      button.toggleAttribute("data-step", steps.has(button.dataset.spot));
    }
    for (const el of scene.querySelectorAll("[data-path]")) {
      const seen = !path || el.getAttribute("data-path").split(" ").includes(path);
      el.toggleAttribute("data-off", !seen);
    }
    // Always after a redraw, when no path is the one the names were placed for.
    if (drawn.path !== path) placeNames();
  }

  return {
    draw,
    mark,
    /** @param {ReturnType<typeof import("./relations.js").systemMap>} next */
    show(next) {
      map = next;
      laid = layout(next);
    },
    focus: (id) => find(id)?.focus({ preventScroll: true }),
  };
}
