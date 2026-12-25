//! `docs/environment.md` is the table as a page (#922).

use std::path::Path;

#[test]
fn the_page_is_the_table() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docs/environment.md");
    let page = std::fs::read_to_string(path).unwrap_or_default();
    assert!(!page.is_empty(), "there is no page: run `just codegen`");
    assert_eq!(
        page,
        desk_env::page(),
        "the page is not the table's: run `just codegen`"
    );
}
