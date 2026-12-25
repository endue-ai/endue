use super::*;

fn person(text: &str) -> Value {
    json!({ "role": "user", "content": text })
}

fn at(at: &str, text: &str) -> Value {
    json!({ "role": "user", "content": text, "at": at })
}

fn her(text: &str) -> Value {
    json!({ "role": "assistant", "content": text })
}

fn step(name: &str, arguments: Value, answer: &str) -> [Value; 2] {
    let call = json!({ "function": { "name": name, "arguments": arguments } });
    [
        json!({ "role": "assistant", "content": "", "tool_calls": [call] }),
        json!({ "role": "tool", "tool_name": name, "content": answer }),
    ]
}

fn text(message: &Value) -> &str {
    message["content"].as_str().unwrap()
}

/// What the model is asked to write notes with, as text.
fn asked(older: &[Value], room: usize) -> String {
    let request = request(older, room);
    assert_eq!(request.len(), 1);
    text(&request[0]).to_owned()
}

#[test]
fn the_model_is_asked_for_what_the_part_was_about() {
    let talk = [person("tell me about the moon"), her("It is bright.")];
    let said = asked(&talk, 10_000);
    assert!(said.contains("Person: tell me about the moon"), "{said}");
    assert!(said.contains("Eris: It is bright.") && said.contains("at most 200 words"));

    let mut work = vec![person("fix the test")];
    work.extend(step("desk_work_run", json!({ "command": "make" }), "ok"));
    let said = asked(&work, 10_000);
    assert!(
        said.contains("Eris called desk_work_run with {\"command\":\"make\"}"),
        "{said}"
    );
    assert!(said.contains("go on with the work from it alone") && said.contains("Up to 600 words"));
    assert!(!said.contains("{words}"));
}

#[test]
fn a_longer_part_may_have_more_words() {
    let words = |bytes: usize| {
        let said = asked(&[person(&"z".repeat(bytes))], 1_000_000);
        let words = said.split_once("at most ").unwrap().1;
        words.split_once(' ').unwrap().0.parse::<usize>().unwrap()
    };
    let all: Vec<usize> = [0, 24_000, 48_000, 60_000, 96_000, 700_000]
        .map(words)
        .into();
    assert_eq!(all, [200, 200, 400, 500, 800, 800]);
}

#[test]
fn it_reads_when_each_line_was_said_and_what_the_person_said_alone() {
    let desk = "[The desk]\n메모\n[The person says:]\n";
    let line = |words: &str| {
        let mut line = at("2026-12-19T21:40:00.000+09:00", &format!("{desk}{words}"));
        line["desk"] = desk.len().into();
        line
    };
    let older = [
        person("전에 한 말"),
        her("네."),
        line("백업해 줘"),
        her("실패했어요."),
        // The desk asks the line again to have it checked.
        line("백업해 줘"),
        her("디스크가 가득 찼어요."),
        at("2026-12-20T08:00:00.000+09:00", "백업해 줘"),
    ];
    for said in [
        asked(&older, 10_000),
        text(&listed(&older, 10_000)[0]).to_owned(),
    ] {
        assert!(!said.contains("The desk]"), "{said}");
        assert!(said.contains(": 전에 한 말\n"), "{said}");
        let dated = "(Saturday 2026-12-19 21:40) 백업해 줘";
        assert_eq!(said.matches(dated).count(), 1, "{said}");
        assert!(
            said.contains("(Sunday 2026-12-20 08:00) 백업해 줘"),
            "{said}"
        );
        assert_eq!(said.matches("실패했어요.").count(), 1);
        assert_eq!(said.matches("가득 찼어요.").count(), 1);
    }
}

#[test]
fn a_long_part_goes_with_less_of_what_the_tools_answered_then_without_its_middle() {
    let mut older = vec![person("read them all")];
    for n in 0..40 {
        let page = format!("page {n}\n{}", "가나다 ".repeat(800));
        older.extend(step("desk_work_read", json!({ "path": n }), &page));
    }
    for room in [400_000, 100_000, 30_000, 9_000] {
        let said = asked(&older, room);
        assert!(said.len() <= room + 200, "{} in {room}", said.len());
        assert!(
            said.contains("Person: read them all") && said.ends_with("Write the summary alone.")
        );
        assert!(said.contains("page 39"), "the newest part stays: {room}");
        assert_eq!(said.contains("is left out.)"), room == 9_000, "{room}");
    }
}

#[test]
fn the_desks_own_notes_name_what_was_said_and_the_calls() {
    let mut older = standing(WRITTEN, "You were asked for a parser.").to_vec();
    older.push(person("now the tests"));
    older.extend(step(
        "desk_work_read",
        json!({ "path": "a.rs" }),
        "fn a() {}",
    ));
    older.extend(step(
        "desk_work_run",
        json!({ "command": "make test" }),
        "The tool failed: no such file\nmore",
    ));
    older.push(her("One of them fails."));
    let notes = listed(&older, 10_000);
    assert!(are_notes(&notes[0]) && !are_notes(&notes[1]));
    let said = text(&notes[0]);
    let expected = "You were asked for a parser.\nThe person said: now the tests\nYou said: \
                    One of them fails.\nYou called, in this order:\n- desk_work_read \
                    {\"path\":\"a.rs\"}: worked\n- desk_work_run {\"command\":\"make \
                    test\"}: failed: no such file\n";
    assert!(said.contains(expected), "{said}");

    let many: Vec<Value> = (0..200)
        .flat_map(|n| step("desk_work_read", json!({ "path": n }), "ok"))
        .collect();
    let notes = listed(&many, 10_000);
    let said = text(&notes[0]);
    assert!(said.contains("after 140 calls left out") && said.contains("{\"path\":199}"));
    assert!(!said.contains("{\"path\":139}") && said.len() < 5_000);
}

#[test]
fn the_desks_own_notes_stay_within_their_bytes_and_say_what_they_leave_out() {
    let told = "You were asked for a parser. ".repeat(100);
    let mut older = standing(LISTED, &told).to_vec();
    for n in 0..300 {
        older.push(person(&format!("줄 {n}: {}", "말 ".repeat(n))));
        older.extend(step("mail", json!({ "n": n }), "ok"));
        older.push(her(&format!("답 {n}")));
    }
    for most in [0, 40, 1_000, 3_000, 24_000] {
        let notes = listed(&older, most);
        let said = text(&notes[0]);
        // What names its parts comes on top.
        assert!(said.len() < most + 400, "{} of {most}", said.len());
        assert!(are_notes(&notes[0]));
        if most >= 1_000 {
            assert!(said.contains("You were asked for a parser."), "{said}");
            assert!(said.contains("older lines are left out here.)"), "{said}");
            assert!(said.contains("You said: 답 299") && !said.contains("줄 0:"));
            assert!(said.contains("- mail {\"n\":299}: worked"));
        }
    }
    // Notes on notes keep what the first ones told.
    let again = listed(
        &[listed(&older, 3_000).to_vec(), vec![person("더")]].concat(),
        3_000,
    );
    assert!(text(&again[0]).contains("You were asked for a parser."));
    assert_eq!(text(&again[0]).matches(OPENS).count(), 1);
    assert_eq!(text(&listed(&[], 1_000)[0]).trim(), LISTED);
}

#[test]
fn notes_alone_are_worth_no_new_ones() {
    let notes = written("We spoke of the moon.", 1_000).to_vec();
    assert!(are_notes(&notes[0]));
    assert!(!worth(&notes) && !worth(&[]));
    let mut more = notes.clone();
    more.push(person("and the sun?"));
    assert!(worth(&more) && worth(&more[2..]));
    // Of notes that are too long themselves the start is kept.
    let long = written(&"아주 긴 글. ".repeat(1_000), 900);
    assert!(text(&long[0]).len() < 1_000);
}
