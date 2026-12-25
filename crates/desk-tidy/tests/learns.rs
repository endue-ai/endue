//! What a line gives, whatever a model answers: only what rests on words the person said themselves, and
//! stands a second look.

mod says;

use desk_tidy::{Learned, NoAnswer, learn};
use says::{Says, fact, facts, holds};
use serde_json::{Value, json};

fn learned(fact: &str, words: &str) -> Learned {
    Learned {
        fact: fact.to_owned(),
        words: words.to_owned(),
    }
}

/// A model that finds one fact, and holds it for lasting when it is asked.
fn finds(found: Value) -> Says {
    Says::new([facts([found]), holds("yes", "yes")])
}

#[test]
fn a_fact_rests_on_the_words_it_was_taken_from() {
    let line = "나 회사 옮겼어, 이제 토스에서 일해";
    let model = finds(fact("이제 토스에서 일해", "토스에서 일함.", "yes"));
    assert_eq!(
        learn(&model, line),
        Ok(vec![learned("토스에서 일함", "이제 토스에서 일해")])
    );
    let asked = model.asked();
    assert_eq!(asked.len(), 2);
    assert!(asked[0].user.contains(line), "{:?}", asked[0].user);
    // The second look is at the fact as it would be kept, beside the whole line.
    assert_eq!(asked[1].user, format!("LINE: {line}\nNOTE: 토스에서 일함"));
}

#[test]
fn what_the_line_does_not_say_is_dropped() {
    let line = "I'm in Portland now, find me a gym";
    let here = "I'm in Portland now";
    for made_up in [
        // Words that are not in the line, or too few to say anything.
        fact("I live in Portland", "Lives in Portland", "yes"),
        fact("I", "Lives in Portland", "yes"),
        // A name, a number and a language of the model's own.
        fact(here, "Lives in Portland, Oregon", "yes"),
        fact(here, "Lives in Portland since 2024", "yes"),
        fact(here, "포틀랜드에 삼", "yes"),
        // Nothing, or a page of it.
        fact(here, " ", "yes"),
        fact(here, &"Lives in Portland ".repeat(20), "yes"),
        // So only for now, by its own word.
        fact("find me a gym", "Wants a gym", "no"),
        fact("find me a gym", "Wants a gym", "perhaps"),
    ] {
        // It has no answer for a second look: what is dropped is asked about no more.
        let model = Says::new([facts([made_up.clone()])]);
        assert_eq!(learn(&model, line), Ok(vec![]), "{made_up}");
    }
}

/// What is asked for once, is so today or stands in a text to send may still look like a fact.
#[test]
fn only_what_holds_at_a_second_look_is_learned() {
    let line = "Turn the volume down and close this window";
    let found = || fact("Turn the volume down", "Likes the volume low", "yes");
    for (said, still, kept) in [
        ("yes", "yes", 1),
        ("yes", "no", 0),
        ("no", "yes", 0),
        ("no", "no", 0),
        ("Yes?", "yes", 0),
    ] {
        let model = Says::new([facts([found()]), holds(said, still)]);
        assert_eq!(learn(&model, line).unwrap().len(), kept, "{said} {still}");
    }
    let odd = Says::new([facts([found()]), json!({ "because": "" })]);
    assert!(matches!(learn(&odd, line), Err(NoAnswer::Unread(_))));
}

#[test]
fn what_a_question_asks_is_not_told() {
    for (line, words, told) in [
        (
            "What's my wife's birthday again?",
            "my wife's birthday",
            false,
        ),
        ("우리 딸 생일이 언제였지?", "우리 딸 생일이 언제였지", false),
        ("我住在哪里？帮我查一下", "我住在", false),
        ("Rappelle-moi. Je travaille où ?", "Je travaille où", false),
        (
            "I can't eat shrimp, what do I order?",
            "I can't eat shrimp",
            true,
        ),
        ("뭐 먹을까? 나 새우 못 먹어", "나 새우 못 먹어", true),
        (
            "나 새우 못 먹는데 태국 음식 뭐 먹지?",
            "나 새우 못 먹는데",
            true,
        ),
        ("I'm a nurse. Any jobs near me?", "I'm a nurse", true),
    ] {
        let model = finds(fact(words, words, "yes"));
        assert_eq!(
            learn(&model, line).unwrap().len(),
            usize::from(told),
            "{line}"
        );
    }
}

/// What gemma4 really answered of a line that gives its reason: it copies the whole of it for each fact.
#[test]
fn a_reason_forbids_nothing() {
    for (line, told, turned_round) in [
        (
            "I work nights, so don't ring before noon",
            "Works nights",
            "Wants to be rung before noon",
        ),
        (
            "나 밤에 일하니까 아침에는 울리지 마",
            "밤에 일함",
            "아침에 울리기를 원함",
        ),
    ] {
        let model = finds(fact(line, told, "yes"));
        assert_eq!(
            learn(&model, line).unwrap(),
            [learned(told, line)],
            "{line}"
        );
        let model = Says::new([facts([fact(line, turned_round, "yes")])]);
        assert_eq!(learn(&model, line), Ok(vec![]), "{turned_round}");
    }
}

/// A person says "아홉 시", and the model writes "9시".
#[test]
fn a_number_may_be_said_in_words() {
    let line = "나는 밤에 일하는 편이라 아침 아홉 시 전에는 알림 울리지 마";
    let words = "아침 아홉 시 전에는 알림 울리지 마";
    let told = "아침 9시 이전에는 알림이 울리지 않기를 원함";
    let model = finds(fact(words, told, "yes"));
    assert_eq!(learn(&model, line).unwrap(), [learned(told, words)]);
    let other = "아침 8시 이전에는 알림이 울리지 않기를 원함";
    let model = Says::new([facts([fact(words, other, "yes")])]);
    assert_eq!(learn(&model, line), Ok(vec![]));
}

/// A model writes the keys of its answer as the schema has them, so a verdict that comes first is given
/// before a word was said about the line.
#[test]
fn a_verdict_comes_after_its_reason() {
    let model = finds(fact("나는 부산에 살아", "부산에 삼", "yes"));
    learn(&model, "나는 부산에 살아").unwrap();
    let asked = model.asked();
    for (question, keys) in asked.iter().zip([
        &["about", "facts", "copy", "fact", "lasts"][..],
        &["because", "said", "still"],
    ]) {
        let sent = question.schema.to_string();
        let at = |key: &&str| sent.find(&format!("\"{key}\":{{")).expect("the key");
        assert!(keys.iter().map(at).is_sorted(), "{sent}");
    }
}

/// A model writes a note in the language of the examples rather than in the line's.
#[test]
fn a_line_is_asked_about_with_examples_in_its_language() {
    for (line, language, shown) in [
        ("나는 부산에 살아", "in Korean", "Line: 나"),
        ("私は京都に住んでいます", "in Japanese", "Line: 私"),
        ("我住在杭州，帮我找个健身房", "in Chinese", "Line: 我"),
        ("J'habite à Nantes", "in French", "Line: J"),
        ("Ich wohne in der Pfalz", "in German", "Line: Ich"),
        ("I live in Leeds", "in the language of the line", "Line: I"),
        ("Vivo en Sevilla", "in the language of the line", "Line: I"),
    ] {
        let model = Says::new([facts([])]);
        learn(&model, line).unwrap();
        let told = &model.asked()[0].system;
        assert!(told.contains(&format!("clear without the line, {language}")));
        assert!(told.contains(shown), "{line}: {told}");
    }
}

/// "Tomorrow" says another day every time the note is read.
#[test]
fn a_note_that_tells_a_day_from_today_is_dropped() {
    for (line, note, kept) in [
        (
            "다음 주에 도쿄로 출장 가니까 날씨 알려 줘",
            "다음 주에 도쿄로 출장을 감",
            false,
        ),
        (
            "매주 화요일에 필라테스 가",
            "매주 화요일에 필라테스를 함",
            true,
        ),
        (
            "明天下午两点跟李经理开会",
            "明天下午两点与李经理开会",
            false,
        ),
        ("娘の名前は今日子だよ", "娘の名前は今日子", true),
        (
            "I fly to Denver tomorrow",
            "Flies to Denver tomorrow",
            false,
        ),
        (
            "Aujourd'hui je suis à Lyon",
            "Est à Lyon aujourd'hui",
            false,
        ),
        ("Ich bin heute müde", "Ist heute müde", false),
        ("Ich jogge jeden Morgen", "Joggt jeden Morgen", true),
    ] {
        let model = finds(fact(line, note, "yes"));
        assert_eq!(
            learn(&model, line).unwrap().len(),
            usize::from(kept),
            "{note}"
        );
    }
}

/// Every noun has a capital in German, so one of the model's own is no name it made up; and a Japanese
/// note may be all Chinese characters.
#[test]
fn a_note_is_in_the_lines_language_in_its_own_words() {
    for (line, words, note) in [
        (
            "Ich fahre immer mit dem Rad zur Arbeit",
            "Ich fahre immer mit dem Rad zur Arbeit",
            "Nimmt das Fahrrad zur Arbeit",
        ),
        ("うちは四人家族だよ", "うちは四人家族だよ", "四人家族"),
    ] {
        let model = finds(fact(words, note, "yes"));
        assert_eq!(learn(&model, line), Ok(vec![learned(note, words)]));
    }
    let korean = Says::new([facts([fact("现在住在杭州", "항저우에 삼", "yes")])]);
    assert_eq!(learn(&korean, "我们搬家了，现在住在杭州"), Ok(vec![]));
}

#[test]
fn the_words_may_be_copied_with_other_marks_and_spaces() {
    let model = finds(fact(
        "J’ai un chat ; il s’appelle Filou",
        "A un chat qui s'appelle Filou",
        "yes",
    ));
    let line = "J'ai un chat, il s'appelle Filou";
    assert_eq!(learn(&model, line).unwrap().len(), 1);
}

/// A small model may end a word otherwise than the person did. What is kept is what they said.
#[test]
fn the_words_that_are_kept_are_the_persons_to_the_letter() {
    let line = "우리 딸 생일이 3월 14일이거든, 선물 뭐가 좋을까";
    for (copy, kept) in [
        (
            "우리 딸 생일이 3 월 14 일이다",
            Some("우리 딸 생일이 3월 14일이"),
        ),
        (
            "우리 딸 생일이 3월 14일이거든",
            Some("우리 딸 생일이 3월 14일이거든"),
        ),
        ("딸이 있고 생일은 3월 14일", None),
    ] {
        let model = Says::new([
            facts([fact(copy, "딸 생일은 3월 14일", "yes")]),
            holds("yes", "yes"),
        ]);
        let words = learn(&model, line).unwrap().pop().map(|l| l.words);
        assert_eq!(words.as_deref(), kept, "{copy}");
    }
}

/// The worst a model can make of "don't" is that they want it.
#[test]
fn what_is_not_to_be_is_not_told_as_wanted() {
    for (line, note, kept) in [
        ("회의는 오전에 잡지 마", "오전에 회의를 원함", false),
        ("회의는 오전에 잡지 마", "오전 회의를 원하지 않음", true),
        ("회의는 오전에 잡지 마", "오전에는 회의를 피함", true),
        (
            "Don't call me before nine",
            "Wants calls before nine",
            false,
        ),
        (
            "Don't call me before nine",
            "Wants no calls before nine",
            true,
        ),
        (
            "Don't call me before nine",
            "Doesn't want calls before nine",
            true,
        ),
        ("夜は電話しないで", "夜の電話を望む", false),
        ("夜は電話しないで", "夜の電話は望まない", true),
        ("早上别给我打电话", "早上想接电话", false),
        ("早上别给我打电话", "早上不想接电话", true),
        (
            "Ne m'appelle pas avant neuf heures",
            "Veut des appels avant neuf heures",
            false,
        ),
        (
            "Ruf mich nicht vor neun an",
            "Will keine Anrufe vor neun",
            true,
        ),
        // Nothing is forbidden here.
        ("나 커피 끊었어", "커피를 끊음", true),
    ] {
        let model = finds(fact(line, note, "yes"));
        assert_eq!(
            learn(&model, line).unwrap().len(),
            usize::from(kept),
            "{note}"
        );
    }
}

#[test]
fn a_line_gives_three_facts_at_most_and_none_twice() {
    let line = "딸 이름은 서연이고 아들은 도윤, 강아지는 콩, 고양이는 보리야";
    let found = facts([
        fact("딸 이름은 서연", "딸 이름은 서연", "yes"),
        fact("딸 이름은 서연", "딸 이름은 서연.", "yes"),
        fact("아들은 도윤", "아들 이름은 도윤", "yes"),
        fact("강아지는 콩", "강아지 이름은 콩", "yes"),
        fact("고양이는 보리", "고양이 이름은 보리", "yes"),
    ]);
    // Only the three that are kept are looked at again.
    let yes = || holds("yes", "yes");
    let model = Says::new([found, yes(), yes(), yes()]);
    let told: Vec<String> = learn(&model, line)
        .unwrap()
        .into_iter()
        .map(|l| l.fact)
        .collect();
    assert_eq!(
        told,
        ["딸 이름은 서연", "아들 이름은 도윤", "강아지 이름은 콩"]
    );
}

#[test]
fn a_line_that_is_not_the_persons_to_learn_from_is_never_asked_about() {
    let model = Says::new([]);
    for line in [
        "와이파이 비밀번호는 hanok2026이야",
        "응",
        "https://example.com/article",
        "```\nconst me = 1;\n```",
    ] {
        assert_eq!(learn(&model, line), Ok(vec![]), "{line}");
    }
    assert!(model.asked().is_empty());
}

#[test]
fn an_answer_of_another_shape_is_no_answer() {
    for odd in [
        json!({}),
        json!([]),
        json!({ "facts": "none" }),
        json!({ "facts": [{ "fact": "Lives in Portland" }] }),
    ] {
        let model = Says::new([odd.clone()]);
        let answer = learn(&model, "I'm in Portland now, find me a gym");
        assert!(
            matches!(answer, Err(NoAnswer::Unread(_))),
            "{odd}: {answer:?}"
        );
    }
}

#[test]
fn a_model_that_stops_or_is_gone_says_so() {
    for why in [NoAnswer::Stopped, NoAnswer::Gone("no connection".into())] {
        let model = Says::failing(why.clone());
        assert_eq!(learn(&model, "나는 부산에 살아"), Err(why));
    }
}
