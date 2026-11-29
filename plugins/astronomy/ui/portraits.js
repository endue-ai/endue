// Archival observations. The simulator's clock never changes their observing geometry.
const iceCredit = "Patrick Irwin / University of Oxford / NASA · CC BY 4.0";
const portraits = new Map([
  ["sun", ["SDO · HMI", "2024-05-10", "NASA / SDO / HMI"]],
  [
    "mercury",
    ["MESSENGER · MDIS", "2008-10-06", "NASA / JHU APL / ASU / Carnegie Institution of Washington"],
  ],
  ["venus", ["Mariner 10", "1974-02-07 – 08", "NASA / JPL-Caltech"]],
  ["earth", ["Apollo 17", "1972-12-07", "NASA / Apollo 17 crew"]],
  ["mars", ["Mars Global Surveyor · MOC", "1999-04", "NASA / JPL / MSSS"]],
  ["jupiter", ["Cassini · ISS", "2000-12-07", "NASA / JPL / University of Arizona"]],
  ["saturn", ["Cassini · ISS", "2004-05-07", "NASA / JPL / Space Science Institute"]],
  ["uranus", ["Voyager 2 · ISS", "1986", iceCredit]],
  ["neptune", ["Voyager 2 · ISS", "1989", iceCredit]],
]);
const order = [...portraits.keys()];
const path = (id, suffix = "") => `./portraits/${id}${suffix}.webp`;
export const markerImage = (id) => (portraits.has(id) ? path(id, "-marker") : undefined);

export function portraitViewer(get, t) {
  const dialog = get("portrait-viewer");
  const open = get("portrait-open");
  const preview = get("portrait-preview");
  const photo = get("portrait-photo");
  const viewport = get("portrait-viewport");
  const zoom = get("portrait-zoom");
  let selected, viewed;

  function setZoom(actual) {
    viewport.classList.toggle("actual", actual);
    zoom.setAttribute("aria-pressed", String(actual));
    viewport.scrollLeft = actual ? (viewport.scrollWidth - viewport.clientWidth) / 2 : 0;
    viewport.scrollTop = actual ? (viewport.scrollHeight - viewport.clientHeight) / 2 : 0;
  }

  function show(id) {
    viewed = id;
    const [mission, date, credit] = portraits.get(id);
    get("portrait-title").textContent = t(`body.${id}`);
    get("portrait-observation").textContent = `${mission} · ${date}`;
    get("portrait-description").textContent = t(`portrait.${id}`);
    get("portrait-credit").textContent = credit;
    photo.alt = t(`portrait.${id}`);
    photo.src = path(id);
    setZoom(false);
  }
  function step(delta) {
    show(order[(order.indexOf(viewed) + delta + order.length) % order.length]);
  }
  open.addEventListener("click", () => {
    show(selected);
    dialog.showModal();
  });
  get("portrait-close").addEventListener("click", () => dialog.close());
  get("portrait-previous").addEventListener("click", () => step(-1));
  get("portrait-next").addEventListener("click", () => step(1));
  zoom.addEventListener("click", () => setZoom(zoom.getAttribute("aria-pressed") !== "true"));
  dialog.addEventListener("keydown", (event) => {
    if (zoom.getAttribute("aria-pressed") === "true") return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      step(event.key === "ArrowLeft" ? -1 : 1);
    }
  });
  return (id) => {
    selected = id;
    const observation = portraits.get(id);
    get("portrait").hidden = !observation;
    if (!observation) return;
    const name = t(`body.${id}`);
    preview.src = path(id);
    preview.alt = t(`portrait.${id}`);
    open.setAttribute("aria-label", t("openPortrait", { name }));
    get("portrait-caption").textContent = `${observation[0]} · ${observation[1]}`;
    if (dialog.open) show(viewed);
  };
}
