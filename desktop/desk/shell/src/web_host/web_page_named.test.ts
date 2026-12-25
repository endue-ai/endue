// @vitest-environment jsdom
// What an act on a web view's page reaches (ADR 0974; web_page_named.js), run in a page of the
// test's: the element's kind and name, a link that leads to another page, the button Return
// presses, and the part of the page round it.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

const source = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const files = ["./web_page_text.js", "./web_page_named.js", "./web_page.js"];
new Function(files.map(source).join("\n"))();

type Line = { text: string; heading: boolean };
type Named = {
  kind: string;
  name: string;
  leads?: boolean;
  searches?: boolean;
  secret?: boolean;
  submit?: string | null;
  buttons?: number;
  lines?: Line[];
  written?: string[];
};
type Said = { ok?: Named & { text?: string }; error?: { code: string } };
const scope = globalThis as unknown as {
  __deskPage: (request: Record<string, unknown>) => Said;
  __deskPageState?: unknown;
};
const ask = (request: Record<string, unknown>) =>
  scope.__deskPage({ at: location.href, ...request });

function page(html: string) {
  scope.__deskPageState = undefined;
  document.body.innerHTML = html;
}

/** What the page says of the element with this name, by the ref a read gave it. */
function named(name: string): Named {
  const text = String(ask({ do: "read" }).ok?.text);
  const ref = new RegExp(`\\[(e\\d+) \\w+ "${name}"`, "u").exec(text)?.[1];
  expect(ref, `${name} in ${text}`).toBeDefined();
  const said = ask({ do: "named", ref });
  expect(said.error).toBeUndefined();
  return said.ok as Named;
}

describe("what an act on a page reaches", () => {
  beforeEach(() => page(""));

  it("is its kind and its name, and a link that only leads to another page", () => {
    page(`<a href="/tickets">승차권 예매</a> <a href="#top">위로</a> <a href="javascript:pay()">결제</a>
      <a href="/cart" role="button">Cart</a> <a href="/x" onclick="buy()">Buy</a>
      <button>결제하기</button> <div role="tab">Reviews</div>`);
    expect(named("승차권 예매")).toMatchObject({ kind: "link", name: "승차권 예매", leads: true });
    for (const here of ["위로", "결제", "Cart", "Buy"]) expect(named(here).leads, here).toBe(false);
    expect(named("결제하기")).toMatchObject({ kind: "button", leads: false });
    expect(named("Reviews").kind).toBe("tab");
  });

  it("says the button Return presses for a one-line field, and never one that sends nothing", () => {
    page(`<form><input aria-label="Card"><button type="button">Scan</button><button>Pay</button></form>
      <form role="search"><input aria-label="From"><button>Go</button></form>
      <input aria-label="Alone"><form><textarea aria-label="Note"></textarea><button>Save</button></form>`);
    expect(named("Card")).toMatchObject({ kind: "field", submit: "Pay", searches: false });
    expect(named("From")).toMatchObject({ submit: "Go", searches: true });
    expect(named("Alone").submit).toBeNull();
    expect(named("Note").submit, "Return there is a new line").toBeNull();
  });

  it("says the lines of the question round a button, headings apart, and nothing of the page past it", () => {
    page(`<p>Our store sells and deletes nothing</p>${"<button>x</button>".repeat(8)}
      <div role="dialog" aria-label="Order"><h2>Pay 12,000?</h2><p>To the shop</p>
      <button>No</button> <button>확인</button></div>`);
    const yes = named("확인");
    expect(yes.buttons).toBe(2);
    expect(yes.lines).toEqual([
      { text: "Order", heading: true },
      { text: "Pay 12,000?", heading: true },
      { text: "To the shop", heading: false },
    ]);
  });

  it("names the fields that hold something, never what they hold", () => {
    page(`<div><textarea aria-label="댓글">좋은 글이에요</textarea><input aria-label="Nick">
      <input type="password" aria-label="Password" value="hunter2"><button>등록</button></div>`);
    const said = named("등록");
    expect(said.written).toEqual(["댓글"]);
    expect(JSON.stringify(said)).not.toMatch(/좋은 글|hunter2/u);
    // A password's field says that it is one, and nothing else is.
    expect(named("Password")).toMatchObject({ kind: "field", secret: true });
    for (const plain of ["Nick", "댓글", "등록"]) expect(named(plain).secret, plain).toBe(false);
  });

  it("is what has the keys without a ref, and nothing where nothing has them", () => {
    page(`<input aria-label="Search" type="search" id="q">`);
    expect(ask({ do: "named" }).ok).toEqual({ kind: "", name: "" });
    document.getElementById("q")?.focus();
    expect(ask({ do: "named" }).ok).toMatchObject({ kind: "field", searches: true });
  });

  it("answers a ref that is gone and a page of another site as an act would", () => {
    page("<button>Go</button>");
    expect(ask({ do: "named", ref: "e404" }).error?.code).toBe("not_found");
    const away = scope.__deskPage({ at: "https://elsewhere.test/", do: "named" });
    expect(away.error?.code).toBe("moved");
  });

  it("cuts a name and the lines of a long page", () => {
    page(
      `<div><button aria-label="${"가".repeat(500)}">x</button>${"<p>line</p>".repeat(90)}</div>`,
    );
    const text = String(ask({ do: "read" }).ok?.text);
    const ref = /\[(e\d+)/u.exec(text)?.[1];
    const said = ask({ do: "named", ref }).ok as Named;
    expect(Array.from(said.name)).toHaveLength(300);
    expect(said.lines).toHaveLength(40);
  });
});
