//! The Korean rules. `en.rs` says the same commands (a test compares them): a new command is
//! a row in each.

use super::{Make, Rule};
use crate::{Amount, Command, Dir, FixOp, ListenOp, SystemOp, WindowOp};

const fn rule(pattern: &'static str, make: Make) -> Rule {
    Rule { pattern, make }
}

/// A name or an address without the quotes and the full stop a recogniser put around it.
fn bare(said: String) -> String {
    said.trim_matches(|c: char| c.is_whitespace() || "\"'“”‘’.!?,".contains(c))
        .to_owned()
}

pub(super) const RULES: &[Rule] = &[
    rule("멈춰", Make::Just(|| Command::Stop)),
    rule("그만", Make::Just(|| Command::Stop)),
    rule("스톱", Make::Just(|| Command::Stop)),
    rule("취소", Make::Just(|| Command::Cancel)),
    rule("되돌려", Make::Just(|| Command::Undo)),
    rule("되돌리기", Make::Just(|| Command::Undo)),
    rule("번호", Make::Just(|| Command::ShowNumbers)),
    rule("번호 보여줘", Make::Just(|| Command::ShowNumbers)),
    rule("격자", Make::Just(|| Command::ShowGrid)),
    rule(
        "아래로",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Step)),
    ),
    rule(
        "내려",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Step)),
    ),
    rule(
        "위로",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Step)),
    ),
    rule(
        "올려",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Step)),
    ),
    rule(
        "맨 아래로",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::End)),
    ),
    rule(
        "맨 위로",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::End)),
    ),
    rule(
        "계속 내려",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Keep)),
    ),
    rule(
        "계속 올려",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Keep)),
    ),
    rule("더", Make::Just(|| Command::More)),
    rule(
        "왼쪽 절반",
        Make::Just(|| Command::Window(WindowOp::LeftHalf)),
    ),
    rule(
        "오른쪽 절반",
        Make::Just(|| Command::Window(WindowOp::RightHalf)),
    ),
    rule("전체 화면", Make::Just(|| Command::Window(WindowOp::Full))),
    rule("다음 창", Make::Just(|| Command::Window(WindowOp::Next))),
    rule(
        "이전 창",
        Make::Just(|| Command::Window(WindowOp::Previous)),
    ),
    rule("닫아", Make::Just(|| Command::Window(WindowOp::Close))),
    rule("창 닫아", Make::Just(|| Command::Window(WindowOp::Close))),
    rule("최소화", Make::Just(|| Command::Window(WindowOp::Minimize))),
    rule("이 앱 종료", Make::Just(|| Command::QuitApp(None))),
    rule("복사", Make::Just(|| Command::Keys("cmd+c".into()))),
    rule("붙여넣기", Make::Just(|| Command::Keys("cmd+v".into()))),
    rule("잘라내기", Make::Just(|| Command::Keys("cmd+x".into()))),
    rule("실행 취소", Make::Just(|| Command::Keys("cmd+z".into()))),
    rule(
        "다시 실행",
        Make::Just(|| Command::Keys("cmd+shift+z".into())),
    ),
    rule("전체 선택", Make::Just(|| Command::Keys("cmd+a".into()))),
    rule("저장", Make::Just(|| Command::Keys("cmd+s".into()))),
    rule("받아쓰기", Make::Just(|| Command::Dictation(true))),
    rule("받아쓰기 끝", Make::Just(|| Command::Dictation(false))),
    rule(
        "그 문장 지워",
        Make::Just(|| Command::Fix(FixOp::DeleteSentence)),
    ),
    rule(
        "마지막 단어 다시",
        Make::Just(|| Command::Fix(FixOp::RetryWord)),
    ),
    rule(
        "소리 키워",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "소리 올려",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "소리 줄여",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "소리 내려",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule("소리 꺼", Make::Just(|| Command::System(SystemOp::Mute))),
    rule("밝게", Make::Just(|| Command::System(SystemOp::Brighter))),
    rule("어둡게", Make::Just(|| Command::System(SystemOp::Dimmer))),
    rule("화면 잠가", Make::Just(|| Command::System(SystemOp::Lock))),
    rule(
        "화면 찍어",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "방해 금지 켜",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(true))),
    ),
    rule(
        "방해 금지 꺼",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(false))),
    ),
    rule(
        "다크 모드 켜",
        Make::Just(|| Command::System(SystemOp::DarkMode(true))),
    ),
    rule(
        "다크 모드 꺼",
        Make::Just(|| Command::System(SystemOp::DarkMode(false))),
    ),
    rule("재시동", Make::Just(|| Command::System(SystemOp::Restart))),
    rule(
        "다시 시작",
        Make::Just(|| Command::System(SystemOp::Restart)),
    ),
    rule("로그아웃", Make::Just(|| Command::System(SystemOp::LogOut))),
    rule(
        "에리스 쉬어",
        Make::Just(|| Command::Listen(ListenOp::Rest)),
    ),
    rule("쉬어", Make::Just(|| Command::Listen(ListenOp::Rest))),
    rule("에리스", Make::Just(|| Command::Listen(ListenOp::Wake))),
    rule(
        "뭐라고 들었어",
        Make::Just(|| Command::Listen(ListenOp::WhatHeard)),
    ),
    rule(
        "뭐라고 말할 수 있어",
        Make::Just(|| Command::Listen(ListenOp::WhatCanISay)),
    ),
    rule(
        "새 탭",
        Make::Just(|| Command::Verb("tab.new".into(), None)),
    ),
    rule(
        "탭 닫아",
        Make::Just(|| Command::Verb("tab.close".into(), None)),
    ),
    rule(
        "다음 탭",
        Make::Just(|| Command::Verb("tab.next".into(), None)),
    ),
    rule(
        "이전 탭",
        Make::Just(|| Command::Verb("tab.previous".into(), None)),
    ),
    rule("뒤로", Make::Just(|| Command::Verb("back".into(), None))),
    rule(
        "앞으로",
        Make::Just(|| Command::Verb("forward".into(), None)),
    ),
    rule(
        "새로 고침",
        Make::Just(|| Command::Verb("reload".into(), None)),
    ),
    rule("새 글", Make::Just(|| Command::Verb("new".into(), None))),
    rule("새 메일", Make::Just(|| Command::Verb("new".into(), None))),
    rule("답장", Make::Just(|| Command::Verb("reply".into(), None))),
    rule("보내", Make::Just(|| Command::Verb("send".into(), None))),
    rule("보내기", Make::Just(|| Command::Verb("send".into(), None))),
    rule("음소거", Make::Just(|| Command::Verb("mute".into(), None))),
    rule(
        "카메라",
        Make::Just(|| Command::Verb("camera".into(), None)),
    ),
    rule(
        "회의 나가",
        Make::Just(|| Command::Verb("leave".into(), None)),
    ),
    rule("재생", Make::Just(|| Command::Verb("play".into(), None))),
    rule(
        "일시 정지",
        Make::Just(|| Command::Verb("play".into(), None)),
    ),
    rule("다음 곡", Make::Just(|| Command::Verb("next".into(), None))),
    rule(
        "이전 곡",
        Make::Just(|| Command::Verb("previous".into(), None)),
    ),
    rule("{}번", Make::Number(Command::Pick)),
    rule("{}", Make::Number(Command::Pick)),
    rule("{} 열어", Make::App(Command::OpenApp, false)),
    rule("{} 켜", Make::App(Command::OpenApp, false)),
    rule("{} 실행", Make::App(Command::OpenApp, false)),
    rule(
        "{} 종료",
        Make::App(|app| Command::QuitApp(Some(app)), true),
    ),
    rule("{} 꺼", Make::App(|app| Command::QuitApp(Some(app)), true)),
    rule("{}으로", Make::App(Command::SwitchApp, true)),
    rule("{}로", Make::App(Command::SwitchApp, true)),
    rule("{} 눌러", Make::Words(|said| Command::Press(bare(said)))),
    rule("{} 클릭", Make::Words(|said| Command::Press(bare(said)))),
    rule("입력 {}", Make::Words(Command::Type)),
    rule(
        "주소 {}",
        Make::Words(|said| Command::Verb("go".into(), Some(bare(said)))),
    ),
    rule(
        "찾기 {}",
        Make::Words(|said| Command::Verb("find".into(), Some(bare(said)))),
    ),
];
