// Pictures in brain-echo (endue ADR 0465): an ImagePart beside text in a message or a tool result,
// checked against the contract by hand, and said back as its media type and size.

/** The most base64 characters a picture holds: 5 MiB decoded. */
export const MAX_DATA = 6990508;
const MEDIA_TYPES = ["image/png", "image/jpeg", "image/webp"];
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const only = (v, keys) => Object.keys(v).every((key) => keys.includes(key));

/** A TextPart or an ImagePart, as the contract's ContentPart says. */
export function contentPart(v) {
  if (!isObject(v)) return false;
  if (v.type === "text") return only(v, ["type", "text"]) && typeof v.text === "string";
  return (
    v.type === "image" &&
    only(v, ["type", "mediaType", "data"]) &&
    MEDIA_TYPES.includes(v.mediaType) &&
    typeof v.data === "string" &&
    v.data.length >= 4 &&
    v.data.length <= MAX_DATA &&
    BASE64.test(v.data)
  );
}

/** A tool result's optional content: one to eight parts. */
export const toolContent = (v) =>
  Array.isArray(v) && v.length >= 1 && v.length <= 8 && v.every(contentPart);

/** How many bytes base64 `data` decodes to. */
export const byteLength = (data) => Math.floor((data.replace(/=+$/, "").length * 3) / 4);

/** The pictures of `parts` in words: "a picture (image/png, 68 bytes)", one per picture, or "". */
export function seen(parts) {
  return (parts ?? [])
    .filter((part) => part.type === "image")
    .map((part) => `a picture (${part.mediaType}, ${byteLength(part.data)} bytes)`)
    .join(" and ");
}

/** The words of a message: its last text part (the parts before it are context). */
export const lastText = (parts) => parts.filter((part) => part.type === "text").at(-1)?.text ?? "";
