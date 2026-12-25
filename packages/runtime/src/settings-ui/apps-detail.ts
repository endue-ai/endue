/**
 * An installed app's detail in Settings › Apps (ADR 0930), opened from its name: its switch, where it
 * came from and its version, when and why that version came, and what it may do now (its grants,
 * each since when). An app a market lists keeps Settings › Market's own buttons and question
 * (Update with the review, Go back, Remove) and its Updates choice; a made app, or a market app its
 * market no longer lists, is removed after a question; the installer's says it can only be turned
 * off, and a folder's says which folder to remove. An update's notes from its market follow
 * (ADR 0933). A made app that declares what it may reach shows its review again (app.review,
 * ADR 0949), so the person can change the answer they gave; in a development build, its Export… and
 * Submit… (apps-publish.ts, ADR 0967). Back returns to the list.
 */
import type { AppInfo, Grant, MarketListing } from "@endue-ai/bridge";
import { type ErrorPanel, failureLine } from "../failure";
import { markOfApp } from "../shell/app-icons";
import { h } from "../shell/dom";
import { dateText, holdText, notLoaded, originOf, originText, said, whyText } from "./apps-facts";
import { type PublishParts, publishRow } from "./apps-publish";
import type { SettingsLanguage } from "./copy";
import { notesPart } from "./market-notes";
import type { EntryParts } from "./market-row";
import { hostOf, permissionText, say } from "./market-words";

export interface DetailParts {
  language: SettingsLanguage;
  name: string;
  /** The app's on and off switch, as its row draws it. */
  turn: HTMLElement;
  /** Its switch, when it did not go through. */
  unturned?: ErrorPanel;
  /** Its market's listing, with Settings › Market's parts for it. */
  market?: { listing: MarketListing; parts: EntryParts };
  /** Its remove, for one no market lists that app.remove takes (made, or no longer listed). */
  remove?: {
    asking: boolean;
    busy: boolean;
    trouble?: ErrorPanel;
    ask(): void;
    yes(): void;
    no(): void;
  };
  /** Its review, for a made app that declares what it may reach (ADR 0949). */
  review?: {
    busy: boolean;
    /** Whether app.review put it in front of the person; undefined until it is asked. */
    asked?: boolean;
    trouble?: ErrorPanel;
    ask(): void;
  };
  /** Export… and Submit…, for a made app in a development build (ADR 0967). */
  publish?: PublishParts;
  /** Its grants, or why they could not be read; undefined while they are read. */
  grants: Grant[] | { error: unknown } | undefined;
  /** Reads the grants again. */
  reread(): void;
  back(): void;
}

const part = (...children: Array<HTMLElement | string | null>) =>
  h("div", { class: "market-detail-part" }, children);
/** A detail's part around `child`, or nothing when there is none. */
const inPart = (child: HTMLElement | null) => (child ? part(child) : null);

/** The remove button, its question or that it works. */
function removePart(remove: NonNullable<DetailParts["remove"]>, d: DetailParts) {
  const tr = (key: Parameters<typeof say>[1]) => say(d.language, key);
  if (remove.busy)
    return h("div", { class: "connection-actions" }, h("span", { role: "status" }, tr("working")));
  if (remove.asking) return h("div", { class: "connection-actions" });
  return h(
    "div",
    { class: "connection-actions" },
    h(
      "button",
      {
        type: "button",
        class: "btn btn-xs btn-outline",
        "data-action": "remove",
        onClick: remove.ask,
      },
      tr("remove"),
    ),
  );
}

function removeAsk(remove: NonNullable<DetailParts["remove"]>, d: DetailParts) {
  if (!remove.asking || remove.busy) return null;
  const tr = (key: Parameters<typeof say>[1]) => say(d.language, key);
  return h(
    "div",
    {
      class: "market-ask",
      role: "alertdialog",
      "aria-label": said(d.language, "removeAsk", { name: d.name }),
    },
    h("p", {}, said(d.language, "removeAsk", { name: d.name })),
    h(
      "div",
      { class: "connection-actions" },
      h(
        "button",
        { type: "button", class: "btn btn-xs btn-danger", onClick: remove.yes },
        tr("remove"),
      ),
      h(
        "button",
        { type: "button", class: "btn btn-xs btn-outline", onClick: remove.no },
        tr("cancel"),
      ),
    ),
  );
}

/** Where it came from in full: the market's host, or the folder it runs from. */
function whence(app: AppInfo, d: DetailParts): string {
  const origin = originText(app, d.language);
  const market = d.market?.listing.market;
  if (originOf(app) === "market" && market)
    return `${origin} · ${said(d.language, "from", { host: hostOf(market) })}`;
  return origin;
}

/** What the installer's app, or a folder's, cannot do here. */
function limit(app: AppInfo, language: SettingsLanguage): string | null {
  const origin = originOf(app);
  if (origin === "base") return said(language, "base");
  if (origin === "developer" && app.folder) return said(language, "folder", { folder: app.folder });
  return null;
}

/** A made app's review, shown again on the person's word, and what came of it. */
function reviewRow(review: NonNullable<DetailParts["review"]>, language: SettingsLanguage) {
  const told =
    review.asked === undefined
      ? null
      : said(language, review.asked ? "reviewShown" : "reviewUnheard");
  return h(
    "div",
    { class: "settings-row", "data-row": "review" },
    h(
      "div",
      { class: "settings-row-label" },
      h("p", {}, said(language, "reviewHint")),
      told ? h("p", { role: "status" }, told) : null,
    ),
    h(
      "button",
      {
        type: "button",
        class: "btn btn-xs btn-outline",
        "data-key": "apps-review",
        disabled: review.busy,
        onClick: review.ask,
      },
      said(language, "reviewAsk"),
    ),
    review.trouble ? failureLine(review.trouble) : null,
  );
}

function allowed({ grants, language, reread }: DetailParts) {
  if (grants === undefined) return null;
  if (!Array.isArray(grants)) {
    const { error } = grants;
    return part(failureLine({ title: said(language, "allowedFailed"), error, retry: reread }));
  }
  if (grants.length === 0)
    return part(h("h3", {}, said(language, "allowed")), h("p", {}, said(language, "allowedNone")));
  return part(
    h("h3", {}, said(language, "allowed")),
    h(
      "ul",
      {},
      grants.map((grant) =>
        h(
          "li",
          {},
          said(language, "since", {
            permission: permissionText(grant.permission, language),
            date: dateText(grant.grantedAt, language),
          }),
        ),
      ),
    ),
  );
}

export function appDetail(app: AppInfo, d: DetailParts): HTMLElement {
  const { language, market, remove } = d;
  const version = app.manifest?.version;
  const offered = market?.listing.state === "update" ? market.listing.entry.version : undefined;
  const status = [
    version ? say(language, "version", { version }) : null,
    offered ? said(language, "update", { version: offered }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const why = whyText(app.installed, language);
  const broken = notLoaded(app, language);
  const note = limit(app, language);
  const [turning, trouble] = [broken ?? d.unturned, market?.parts.trouble ?? remove?.trouble];
  return h(
    "section",
    { class: "settings-group market-detail", "data-detail": app.id },
    h(
      "div",
      { class: "market-detail-bar" },
      h(
        "button",
        {
          type: "button",
          class: "btn btn-xs btn-outline",
          "data-key": "apps-back",
          onClick: d.back,
        },
        say(language, "back"),
      ),
    ),
    h(
      "div",
      { class: "market-detail-head" },
      markOfApp(app.id, "lg", d.name),
      h("h2", { class: "market-detail-name" }, d.name),
    ),
    h(
      "div",
      { class: "settings-group-rows" },
      h(
        "div",
        { class: "settings-row", "data-row": "turn" },
        h(
          "div",
          { class: "settings-row-label" },
          h("span", {}, said(language, "on")),
          broken ? null : h("p", {}, holdText(app, language) ?? said(language, "onHint")),
        ),
        d.turn,
        turning ? failureLine(turning) : null,
      ),
      h(
        "div",
        { class: "settings-row", "data-row": "version" },
        h(
          "div",
          { class: "settings-row-label" },
          h("p", {}, whence(app, d)),
          status ? h("p", {}, status) : null,
          why ? h("p", {}, why) : null,
          market?.parts.ask ?? (remove ? removeAsk(remove, d) : null),
        ),
        market?.parts.actions ?? (remove ? removePart(remove, d) : null),
        trouble ? failureLine(trouble) : null,
      ),
      market?.parts.updates ?? null,
      // While the update's review is open, the notes are in it.
      inPart(market && !market.parts.ask ? notesPart(market.listing, language) : null),
      note ? part(h("p", {}, note)) : null,
      d.review ? reviewRow(d.review, language) : null,
      d.publish ? publishRow(d.publish, language) : null,
      allowed(d),
    ),
  );
}
