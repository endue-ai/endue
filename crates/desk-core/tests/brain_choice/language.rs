use super::*;

#[test]
fn the_first_turn_and_its_fallback_use_the_desk_language() {
    let echo = Echo::start();
    let home = home("brain-choice-language");
    let fallback = named("local", echo.url());
    let brains = Brains::default()
        .with_endue(closed())
        .with_claude(fallback.clone());
    let (core, deliveries) = core_on(brains, &home);
    core.set_system_language(desk_bridge::AudioLang::Ko);
    choose(&core, "endue");
    let (_, reply) = turn(&core, &deliveries, "hello");
    assert!(reply.starts_with("지금은 선택한 두뇌"), "{reply}");
    assert!(reply.ends_with("hello"));
    let preference = || {
        fallback
            .last_context
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .facts
            .as_ref()
            .unwrap()
            .iter()
            .find(|f| f.id == "desk.language")
            .unwrap()
            .text
            .clone()
    };
    assert!(preference().contains("Korean"));

    call(
        &core,
        "desk",
        "settings.set",
        json!({"key": "language", "value": "en"}),
    )
    .unwrap();
    assert!(turn(&core, &deliveries, "hello").1.ends_with("hello"));
    assert!(preference().contains("English"));
}
