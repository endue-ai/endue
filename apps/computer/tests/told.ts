// A look's lines (ADR 0973), read back as the parts they are made of.

/** `100 Button disabled @97,236: Send · value 1`, taken apart. */
export function thing(line: unknown) {
  const text = String(line);
  const cut = text.indexOf(": ");
  const [head, said] = cut < 0 ? [text, ""] : [text.slice(0, cut), text.slice(cut + 2)];
  const [, n, at] = [text, /^\d+(?= )/.exec(head)?.[0], /@(-?\d+),(-?\d+)$/.exec(head)];
  return {
    ...(n ? { n: Number(n) } : {}),
    ...(at ? { at: { x: Number(at[1]), y: Number(at[2]) } } : {}),
    label: said.split(" · ")[0],
  };
}
