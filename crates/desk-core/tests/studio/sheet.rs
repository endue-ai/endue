//! The rest of an agent's Studio sheet in its window (ADR 0748): a page of the files it made, the
//! shell's alone, and its wallpaper set to a built-in one and turned off, read back in the facets.

use super::*;

const STUDIO: &str = "studio:manage";

fn shell(tag: &str, fake: &FakePlatform) -> Core {
    let core = desk(tag, fake);
    grant(&core, "desk", json!({"permission": STUDIO}));
    grant(&core, AGENTS, json!({"permission": STUDIO}));
    core
}

#[test]
fn the_shell_alone_reads_an_agents_files() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    fake.state()
        .add_file(&agent, "report.md", "text/markdown", 2048);
    fake.state().add_file(&agent, "chart.png", "image/png", 512);
    let core = shell("studio-sheet-files", &fake);
    let scope = json!({"permission": STUDIO});
    let refused = call(
        &core,
        AGENTS,
        "studio.outputs.list",
        json!({"agentId": agent, "scope": scope}),
    )
    .unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    let read = call(
        &core,
        "desk",
        "studio.outputs.list",
        json!({"agentId": agent, "scope": scope}),
    )
    .unwrap();
    assert_eq!(read["more"], false);
    let names: Vec<&str> = read["outputs"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| o["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["chart.png", "report.md"]);
    assert_eq!(read["outputs"][1]["contentType"], "text/markdown");
    assert_eq!(read["outputs"][1]["sizeBytes"], 2048);
}

#[test]
fn a_built_in_wallpaper_is_set_and_turned_off() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let core = shell("studio-sheet-wallpaper", &fake);
    let scope = json!({"permission": STUDIO});
    let set = call(
        &core,
        AGENTS,
        "studio.agents.wallpaper",
        json!({"agentId": agent, "wallpaper": "flow", "scope": scope}),
    )
    .unwrap();
    assert_eq!(
        set["theme"],
        json!({ "wallpaper": { "source": "builtin", "id": "flow" } })
    );
    let facets = call(
        &core,
        "desk",
        "studio.agents.facets",
        json!({"agentId": agent, "scope": scope}),
    )
    .unwrap();
    assert_eq!(facets["theme"]["wallpaper"]["id"], "flow");
    let off = call(
        &core,
        "desk",
        "studio.agents.wallpaper",
        json!({"agentId": agent, "wallpaper": null, "scope": scope}),
    )
    .unwrap();
    assert_eq!(off["theme"], json!({}));
}
