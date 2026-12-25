//! The page a phone opens (ADR 0645), served as one document: the desk's default tokens and kit, the
//! page's own layout, and its scripts joined into one, each pinned by its hash in the
//! Content-Security-Policy, so nothing else runs or styles it. The sources are plain modules in
//! `desktop/phone/src`, which vitest tests as they are; joining drops their single-line `import`s and
//! the `export` before a declaration, inside one strict function, and then boots the page.

use crate::seal::csp_hash;

const HTML: &str = include_str!("../../../desktop/phone/src/index.html");
const PAGE_CSS: &str = include_str!("../../../desktop/phone/src/phone.css");
const TOKENS: &str = include_str!("../../../packages/ui/src/tokens.css");
const BASE: &str = include_str!("../../../packages/ui/src/base.css");
const COMPONENTS: &str = include_str!("../../../packages/ui/src/components.css");
const PATTERNS: &str = include_str!("../../../packages/ui/src/patterns.css");
const FORCED: &str = include_str!("../../../packages/ui/src/forced-colors.css");

/// The page's modules, each after the ones it imports.
pub const MODULES: [(&str, &str); 4] = [
    (
        "words.js",
        include_str!("../../../desktop/phone/src/words.js"),
    ),
    (
        "seal.js",
        include_str!("../../../desktop/phone/src/seal.js"),
    ),
    ("api.js", include_str!("../../../desktop/phone/src/api.js")),
    (
        "phone.js",
        include_str!("../../../desktop/phone/src/phone.js"),
    ),
];

/// The document and the policy it is served with.
#[derive(Clone, Debug)]
pub struct Page {
    pub html: String,
    pub csp: String,
}

/// A module line the join cannot take.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unjoinable(pub String);

/// The modules as one script that boots the page.
pub fn join(modules: &[(&str, &str)]) -> Result<String, Unjoinable> {
    let mut script = String::from("(() => {\n\"use strict\";\n");
    for (name, source) in modules {
        for line in source.lines() {
            if line.starts_with("import ") {
                if !line.trim_end().ends_with(';') {
                    return Err(Unjoinable(format!(
                        "{name}: an import on more than one line"
                    )));
                }
                continue;
            }
            if line.starts_with("export default") || line.starts_with("export {") {
                return Err(Unjoinable(format!("{name}: {line}")));
            }
            script.push_str(line.strip_prefix("export ").unwrap_or(line));
            script.push('\n');
        }
    }
    script.push_str("boot();\n})();\n");
    Ok(script)
}

impl Page {
    /// The page as the desk serves it.
    pub fn build() -> Result<Self, Unjoinable> {
        let script = join(&MODULES)?;
        let style = [TOKENS, BASE, COMPONENTS, PATTERNS, FORCED, PAGE_CSS]
            .map(str::trim_end)
            .join("\n\n");
        let html = HTML
            .replace("<!--style-->", &format!("<style>{style}</style>"))
            .replace("<!--script-->", &format!("<script>{script}</script>"));
        let csp = format!(
            "default-src 'none'; script-src 'sha256-{}'; style-src 'sha256-{}'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
            csp_hash(&script),
            csp_hash(&style)
        );
        Ok(Self { html, csp })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_page_joins_and_pins_what_it_runs() {
        let page = Page::build().unwrap();
        assert!(page.html.contains("<script>(() => {"));
        assert!(page.html.contains("boot();"));
        assert!(!page.html.contains("<!--script-->"));
        assert!(page.csp.contains("script-src 'sha256-"));
        assert!(!page.csp.contains("unsafe"));
    }

    #[test]
    fn a_module_the_join_cannot_take_is_refused() {
        let split = [("a.js", "import {\n  x,\n} from \"./b.js\";\n")];
        assert!(join(&split).is_err());
        assert!(join(&[("a.js", "export default 1;\n")]).is_err());
        let fine = join(&[(
            "a.js",
            "import { x } from \"./b.js\";\nexport function y() {}\n",
        )]);
        assert!(fine.unwrap().contains("\nfunction y() {}\n"));
    }
}
