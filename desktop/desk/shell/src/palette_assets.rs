//! The palette window frames the shipped palette UI, never an installed app impersonating
//! desk.palette: the binary embeds the very same files as the app folder holds, its page's and its
//! catalogs, and serves them at `desk-app-surface://localhost/_desk/palette/` (`app_scheme.rs`).
//! Ported from the Tauri shell.

const ROOT: &str = "_desk/palette/";

pub fn file(path: &str) -> Option<&'static [u8]> {
    macro_rules! asset {
        ($name:literal) => {
            include_bytes!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../../apps/palette/",
                $name
            )) as &'static [u8]
        };
    }
    Some(match path.strip_prefix(ROOT)? {
        "index.html" => asset!("ui/index.html"),
        "main.js" => asset!("ui/main.js"),
        "keys.js" => asset!("ui/keys.js"),
        "args.js" => asset!("ui/args.js"),
        "dom.js" => asset!("ui/dom.js"),
        "match.js" => asset!("ui/match.js"),
        "search.js" => asset!("ui/search.js"),
        "providers.js" => asset!("ui/providers.js"),
        "row.js" => asset!("ui/row.js"),
        "words.js" => asset!("ui/words.js"),
        "style.css" => asset!("ui/style.css"),
        "messages/de.json" => asset!("messages/de.json"),
        "messages/en.json" => asset!("messages/en.json"),
        "messages/fr.json" => asset!("messages/fr.json"),
        "messages/ja.json" => asset!("messages/ja.json"),
        "messages/ko.json" => asset!("messages/ko.json"),
        "messages/zh.json" => asset!("messages/zh.json"),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;

    #[test]
    fn every_file_of_the_palettes_page_and_its_catalogs_is_served() {
        let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../apps/palette");
        for (folder, at) in [("ui", ""), ("messages", "messages/")] {
            for file in fs::read_dir(app.join(folder)).unwrap() {
                let file = file.unwrap();
                let name = file.file_name().into_string().unwrap();
                if name.starts_with('.') {
                    continue;
                }
                let served = super::file(&format!("_desk/palette/{at}{name}"));
                assert_eq!(served, Some(&*fs::read(file.path()).unwrap()), "{name}");
            }
        }
    }

    #[test]
    fn nothing_else_is_served() {
        assert!(super::file("_desk/palette/../../app.json").is_none());
        assert!(super::file("desk.palette/ui/main.js").is_none());
    }
}
