/**
 * What the iPhone's screen says of an order (ADR 0954), read from its lines: that it was placed, and
 * how long until it arrives. In the desk's six languages, whatever language the desk is in: the
 * phone has its own. Pure.
 */

/** A line of the phone's screen, as `computer.screen.text` answers it. */
export interface Line {
  text: string;
  frame: { x: number; y: number; width: number; height: number };
}

const MINUTE = 60_000;
/** The longest wait taken for one, and the shortest, in minutes. */
const LONGEST = 180;
/** Two lines this near in height stand in one row. */
const ROW = 14;

const ORDERED = [
  /(?:주문|결제|예약|호출|배차)(?:이|가)?\s*(?:완료|접수|확정)(?!\s*(?:하|되면|시|후|전))/u,
  /(?:주문|결제|예약)(?:이|가)?\s*(?:됐|되었|들어갔)/u,
  /\border(?:\s+(?:is|has been))?\s+(?:placed|confirmed|received|complete)/iu,
  /\bpayment(?:\s+(?:is|was))?\s+(?:complete|successful|received)|\bthank(?:s| you) for your order|\b(?:booking|ride) confirmed/iu,
  /(?:注文|決済|支払い|予約)(?:が|を)?(?:完了|確定|受け付け|受付)|ご注文ありがとう/u,
  /(?:下单|支付|付款|预订)成功|订单已(?:提交|确认|接单)|商家已接单/u,
  /\bcommande (?:confirmée|validée|passée|reçue)|\bpaiement (?:accepté|effectué|réussi)|\bmerci pour votre commande/iu,
  /\bbestellung (?:aufgegeben|bestätigt|eingegangen|erhalten)|\bzahlung (?:erfolgreich|erhalten)|\bdanke für (?:deine|ihre) bestellung/iu,
];

/** What stands beside the time something arrives. */
const ARRIVES =
  /도착|배달|배송|예상|소요|남음|남았|\barriv|\bdeliver|\beta\b|\bestimated|到着|お届け|配達|予定|到達|送达|送達|预计|預計|\blivr|\barrivée|\bliefer|\bankunft|\bvoraussichtlich/iu;
/** A time that was, or one that is no wait. */
const PAST = /(?<!오)전|\bago\b|(?<!午)前|\bil y a\b|\bvor\b|이내\s*취소/u;
const MINUTES =
  /(\d{1,3})(?:\s*[~\-–—〜～]\s*(\d{1,3}))?\s*(?:분|mins?\b|minutes?\b|分|minuten?\b)/iu;
const HOURS =
  /(\d)\s*(?:시간|hours?\b|hrs?\b|時間|小时|小時|heures?\b|stunden?\b)\s*(?:(?:and|et|und)\s*)?(\d{1,2})?/iu;
const CLOCK =
  /(오전|오후|午前|午後|上午|下午)?\s*(\d{1,2})\s*(?::|시\s*|時\s*|h\s?)(\d{2})\s*(?:분|分)?\s*([ap]\.?m\b)?/iu;

/** An order of another day, as a list of them says it. */
const DATED = /\d{1,2}\s*(?:월|月)\s*\d|\b\d{1,2}[./]\d{1,2}\b/u;
/** Longer lines tell about orders; they do not say one was placed. */
const SAYS = 60;

const plain = (text: string) => text.normalize("NFKC").replace(/\s+/gu, " ").trim();

/** The lines that say the order was placed and did not stand there `before`. */
export function ordered(lines: readonly Line[], before: ReadonlySet<string>): boolean {
  return lines.some(({ text }) => {
    const line = plain(text);
    if (before.has(line) || line.length > SAYS || DATED.test(line)) return false;
    return ORDERED.some((said) => said.test(line));
  });
}

export const textsOf = (lines: readonly Line[]): Set<string> =>
  new Set(lines.map(({ text }) => plain(text)));

/** The wait a clock time names, its next time round. */
function until(match: RegExpMatchArray, now: number): number | undefined {
  const [, before, hours, minutes, after] = match;
  const half = before ?? after;
  const said = Number(hours);
  if (said > 23 || Number(minutes) > 59) return undefined;
  const late = half !== undefined && /오후|午後|下午|^p/iu.test(half);
  const at = new Date(now);
  at.setHours(late && said < 12 ? said + 12 : half && !late && said === 12 ? 0 : said);
  at.setMinutes(Number(minutes), 0, 0);
  // Without a half of the day, "7:45" in the evening is this evening's.
  const step = half || said > 12 ? 24 : 12;
  while (at.getTime() < now) at.setHours(at.getHours() + step);
  return at.getTime() - now;
}

/**
 * How long until it arrives, in milliseconds: the time that stands with words of arriving, in its line
 * or its row, or a wait alone on its line. Of "30~40분" the sooner: she tells of it in good time.
 */
export function arrivesIn(lines: readonly Line[], now: number): number | undefined {
  const waits = lines.flatMap(({ text, frame }) => {
    const line = plain(text);
    if (PAST.test(line)) return [];
    const row = lines.filter((other) => Math.abs(other.frame.y - frame.y) <= ROW);
    const cued = row.some((other) => ARRIVES.test(other.text));
    const clock = CLOCK.exec(line);
    const rest = clock ? line.replace(clock[0], "") : line;
    const hours = HOURS.exec(rest);
    const minutes = MINUTES.exec(rest);
    if (hours && cued) {
      const all = Number(hours[1]) * 60 + Number(hours[2] ?? 0);
      return [{ wait: all * MINUTE, cued, minutes: true }];
    }
    if (minutes) {
      const alone = line.length === minutes[0].length;
      if (!cued && !alone) return [];
      return [{ wait: Number(minutes[1]) * MINUTE, cued, minutes: true }];
    }
    if (!cued) return [];
    const wait = clock ? until(clock, now) : undefined;
    return wait === undefined ? [] : [{ wait, cued, minutes: false }];
  });
  const fit = waits.filter(({ wait }) => wait > 0 && wait <= LONGEST * MINUTE);
  // Words beside it say more than a number alone, and a wait more than a time of day.
  const rank = (w: (typeof fit)[number]) => (w.cued ? 0 : 2) + (w.minutes ? 0 : 1);
  return fit.sort((a, b) => rank(a) - rank(b))[0]?.wait;
}
