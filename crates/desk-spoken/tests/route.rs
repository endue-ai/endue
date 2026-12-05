//! Acceptance tests of #967: early commit of partials, dictation mode, learned commands, and
//! the modes around them.

use desk_spoken::{
    Amount, Answer, Command, Context, Dir, Lang, ListenOp, Mode, Route, Router, TeachError, expand,
};

fn ko() -> (Router, Context) {
    (Router::new(Lang::Ko), Context::default())
}

#[test]
fn a_partial_commits_only_a_command_no_longer_line_can_change() {
    let (mut router, context) = ko();
    // "받아쓰기" may still become "받아쓰기 끝".
    assert_eq!(router.hear("받아쓰기", false, &context), Route::Wait);
    // "아래로" has no slot and nothing goes on from it.
    assert_eq!(
        router.hear("아래로", false, &context),
        Route::Run(Command::Scroll(Dir::Down, Amount::Step))
    );
    // The final words of the line that already ran are not run again.
    assert_eq!(router.hear("아래로", true, &context), Route::Ignore);
    assert_eq!(
        router.hear("아래로", true, &context),
        Route::Run(Command::Scroll(Dir::Down, Amount::Step))
    );
    // When the final words never come, the next line is heard as itself.
    assert!(matches!(
        router.hear("아래로", false, &context),
        Route::Run(_)
    ));
    assert_eq!(
        router.hear("번호", true, &context),
        Route::Run(Command::ShowNumbers)
    );
    // A line with a slot waits for its end.
    assert_eq!(router.hear("슬랙 열", false, &context), Route::Wait);
    assert_eq!(router.hear("어제 지민이", false, &context), Route::Wait);
}

#[test]
fn in_dictation_only_its_end_and_stop_are_commands() {
    let (mut router, context) = ko();
    assert_eq!(
        router.hear("받아쓰기", true, &context),
        Route::Run(Command::Dictation(true))
    );
    assert_eq!(router.mode(), Mode::Dictation);
    assert_eq!(
        router.hear(" 슬랙 열어. ", true, &context),
        Route::Text("슬랙 열어.".into())
    );
    assert_eq!(router.hear("아래로", false, &context), Route::Wait);
    assert_eq!(
        router.hear("아래로", true, &context),
        Route::Text("아래로".into())
    );
    assert_eq!(
        router.hear("멈춰", false, &context),
        Route::Run(Command::Stop)
    );
    assert_eq!(router.hear("멈춰", true, &context), Route::Ignore);
    assert_eq!(
        router.hear("받아쓰기 끝", true, &context),
        Route::Run(Command::Dictation(false))
    );
    assert_eq!(router.mode(), Mode::Command);
}

#[test]
fn a_learned_phrase_runs_as_a_command_and_expands_to_its_steps() {
    let (mut router, context) = ko();
    let steps = vec!["왼쪽 절반".to_owned(), "방해 금지 켜".to_owned()];
    assert_eq!(router.teach("회의 준비", &steps, &context), Ok(()));
    assert_eq!(
        router.hear("회의 준비.", true, &context),
        Route::Run(Command::Learned("회의 준비".into(), steps.clone()))
    );
    assert_eq!(
        expand(&steps, Lang::Ko, &context).map(|commands| commands.len()),
        Ok(2)
    );

    assert_eq!(
        router.teach("멈춰", &steps, &context),
        Err(TeachError::Phrase)
    );
    assert_eq!(router.teach("퇴근", &[], &context), Err(TeachError::Steps));
    let bad = vec!["왼쪽 절반".to_owned(), "오늘 뭐 먹지".to_owned()];
    assert_eq!(
        router.teach("퇴근", &bad, &context),
        Err(TeachError::Step(1))
    );

    assert!(router.forget("회의준비"));
    assert_eq!(
        router.hear("회의 준비", true, &context),
        Route::Eris("회의 준비".into())
    );
}

#[test]
fn a_number_alone_picks_only_while_numbers_are_on_screen() {
    let (mut router, context) = ko();
    assert_eq!(router.hear("네", true, &context), Route::Ignore);
    assert_eq!(router.hear("십사", true, &context), Route::Ignore);
    assert_eq!(
        router.hear("14번", true, &context),
        Route::Run(Command::Pick(14))
    );
    router.set_picking(true);
    assert_eq!(
        router.hear("십사", true, &context),
        Route::Run(Command::Pick(14))
    );
    assert_eq!(
        router.hear("네", true, &context),
        Route::Run(Command::Pick(4))
    );
}

#[test]
fn resting_hears_only_the_wake_word_and_stop() {
    let (mut router, context) = ko();
    assert_eq!(
        router.hear("에리스 쉬어", true, &context),
        Route::Run(Command::Listen(ListenOp::Rest))
    );
    assert_eq!(router.hear("슬랙 열어", true, &context), Route::Ignore);
    assert_eq!(
        router.hear("멈춰", true, &context),
        Route::Run(Command::Stop)
    );
    assert_eq!(router.mode(), Mode::Resting);
    assert_eq!(
        router.hear("에리스", true, &context),
        Route::Run(Command::Listen(ListenOp::Wake))
    );
    assert_eq!(router.mode(), Mode::Command);
}

#[test]
fn during_a_call_only_lines_with_her_name_are_heard() {
    let (mut router, context) = ko();
    router.set_mode(Mode::Named);
    assert_eq!(router.hear("음소거", true, &context), Route::Ignore);
    assert_eq!(
        router.hear("다음 분기 계획은", true, &context),
        Route::Ignore
    );
    assert_eq!(
        router.hear("에리스, 음소거", true, &context),
        Route::Run(Command::Verb("mute".into(), None))
    );
    assert_eq!(
        router.hear("에리스 회의록 정리해 줘", true, &context),
        Route::Eris("회의록 정리해 줘".into())
    );
}

#[test]
fn an_answer_is_heard_only_while_a_question_waits() {
    let (mut router, context) = ko();
    assert_eq!(router.hear("응", true, &context), Route::Eris("응".into()));
    router.set_asking(true);
    assert_eq!(
        router.hear("응", true, &context),
        Route::Answer(Answer::Yes)
    );
    assert_eq!(
        router.hear("취소", true, &context),
        Route::Answer(Answer::No)
    );
    assert_eq!(
        router.hear("보내 사십칠", true, &context),
        Route::Answer(Answer::Code(47))
    );
    assert_eq!(
        router.hear("보내 47", true, &context),
        Route::Answer(Answer::Code(47))
    );
    // A command still runs, and a partial never answers.
    assert_eq!(router.hear("아래로", false, &context), Route::Wait);
    assert_eq!(
        router.hear("멈춰", false, &context),
        Route::Run(Command::Stop)
    );

    let mut router = Router::new(Lang::En);
    router.set_asking(true);
    assert_eq!(
        router.hear("send forty seven", true, &context),
        Route::Answer(Answer::Code(47))
    );
    assert_eq!(
        router.hear("Yes.", true, &context),
        Route::Answer(Answer::Yes)
    );
}
