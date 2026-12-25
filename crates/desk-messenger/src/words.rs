//! Her words as the messenger draws them: `**bold**` and `` `code` `` become HTML marks and all the
//! rest is escaped, so nothing of an answer, a page or a mail she quotes is ever read as a mark.

/// `text` as the messenger's HTML.
pub fn html(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some((before, mark, inside, after)) = next_mark(rest) {
        escape(before, &mut out);
        let tag = if mark == "`" { "code" } else { "b" };
        out.push_str(&format!("<{tag}>"));
        escape(inside, &mut out);
        out.push_str(&format!("</{tag}>"));
        rest = after;
    }
    escape(rest, &mut out);
    out
}

/// The first marked piece of `text`: what is before it, its mark, what it holds and what is after.
/// A mark that does not close on its line, or holds nothing or a space at its edge, is plain text.
fn next_mark(text: &str) -> Option<(&str, &str, &str, &str)> {
    let mut from = 0;
    while let Some(found) = text[from..].find(['*', '`']) {
        let at = from + found;
        let mark = if text[at..].starts_with('`') {
            "`"
        } else {
            "**"
        };
        if let Some(open) = text[at..].strip_prefix(mark)
            && let Some(close) = open.find(mark)
        {
            let inside = &open[..close];
            let whole = !inside.is_empty() && inside.trim() == inside && !inside.contains('\n');
            if whole {
                return Some((&text[..at], mark, inside, &open[close + mark.len()..]));
            }
        }
        from = at + 1;
    }
    None
}

fn escape(text: &str, out: &mut String) {
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            c => out.push(c),
        }
    }
}

/// How long `text` is as the messenger counts it: UTF-16 units.
pub fn length(text: &str) -> usize {
    text.encode_utf16().count()
}

#[cfg(test)]
mod tests {
    use super::{html, length};

    #[test]
    fn bold_and_code_are_drawn_and_the_rest_is_escaped() {
        assert_eq!(
            html("이렇게 보낼까요? **보내**라고 답해 주세요."),
            "이렇게 보낼까요? <b>보내</b>라고 답해 주세요."
        );
        assert_eq!(html("`a<b` & <i>"), "<code>a&lt;b</code> &amp; &lt;i&gt;");
        assert_eq!(html("**<b>**"), "<b>&lt;b&gt;</b>");
    }

    #[test]
    fn a_mark_that_does_not_close_is_plain() {
        for plain in [
            "2 ** 3",
            "****",
            "** a **",
            "a ` b",
            "**one\ntwo**",
            "*one*",
        ] {
            assert_eq!(html(plain), plain);
        }
        assert_eq!(html("a ** b **c**"), "a ** b <b>c</b>");
    }

    #[test]
    fn length_counts_as_the_messenger_does() {
        assert_eq!(length("가나다"), 3);
        assert_eq!(length("🙂"), 2);
    }
}
