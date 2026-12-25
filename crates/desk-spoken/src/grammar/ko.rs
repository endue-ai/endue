//! The Korean rules. Every language's file says the same commands (a test compares them): a
//! new command is a row in each.

use super::{Make, Rule, bare};
use crate::{Amount, Command, Dir, FixOp, ListenOp, Opening, SystemOp, WindowOp};

const fn rule(pattern: &'static str, make: Make) -> Rule {
    Rule { pattern, make }
}

pub(super) const RULES: &[Rule] = &[
    rule("멈춰", Make::Just(|| Command::Stop)),
    rule("그만", Make::Just(|| Command::Stop)),
    rule("스톱", Make::Just(|| Command::Stop)),
    rule("전부 멈춰", Make::Just(|| Command::StopAll)),
    rule("다 멈춰", Make::Just(|| Command::StopAll)),
    rule("모두 멈춰", Make::Just(|| Command::StopAll)),
    rule("전부 그만", Make::Just(|| Command::StopAll)),
    rule("다 그만", Make::Just(|| Command::StopAll)),
    rule("모두 그만", Make::Just(|| Command::StopAll)),
    rule("전부 중지", Make::Just(|| Command::StopAll)),
    rule("전부 정지", Make::Just(|| Command::StopAll)),
    rule("재개해", Make::Just(|| Command::ResumeAll)),
    rule("재개", Make::Just(|| Command::ResumeAll)),
    rule("전부 재개해", Make::Just(|| Command::ResumeAll)),
    rule("다 재개해", Make::Just(|| Command::ResumeAll)),
    rule("멈춤 풀어", Make::Just(|| Command::ResumeAll)),
    rule("계속해", Make::Just(|| Command::GoOn)),
    rule("계속 말해", Make::Just(|| Command::GoOn)),
    rule("이어서 말해", Make::Just(|| Command::GoOn)),
    rule("이어서 해", Make::Just(|| Command::GoOn)),
    rule("다시 말해", Make::Just(|| Command::SayAgain)),
    rule("한 번 더 말해", Make::Just(|| Command::SayAgain)),
    rule("방금 뭐라고 했어", Make::Just(|| Command::SayAgain)),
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
    rule("한 번 더", Make::Just(|| Command::More)),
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
    // #1259: other ways to say the system commands above.
    rule(
        "스크린샷",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "스크린샷 찍어",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "스크린샷 해",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "화면 캡처",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule("캡처", Make::Just(|| Command::System(SystemOp::Screenshot))),
    rule(
        "캡처 해",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule("스샷", Make::Just(|| Command::System(SystemOp::Screenshot))),
    rule(
        "스샷 찍어",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "볼륨 올려",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "볼륨 키워",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "볼륨 높여",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "소리 높여",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "볼륨 내려",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "볼륨 줄여",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "볼륨 낮춰",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "소리 낮춰",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule("볼륨 꺼", Make::Just(|| Command::System(SystemOp::Mute))),
    rule(
        "밝기 올려",
        Make::Just(|| Command::System(SystemOp::Brighter)),
    ),
    rule(
        "밝기 높여",
        Make::Just(|| Command::System(SystemOp::Brighter)),
    ),
    rule(
        "화면 밝게",
        Make::Just(|| Command::System(SystemOp::Brighter)),
    ),
    rule(
        "밝기 내려",
        Make::Just(|| Command::System(SystemOp::Dimmer)),
    ),
    rule(
        "밝기 낮춰",
        Make::Just(|| Command::System(SystemOp::Dimmer)),
    ),
    rule(
        "화면 어둡게",
        Make::Just(|| Command::System(SystemOp::Dimmer)),
    ),
    rule("화면 잠금", Make::Just(|| Command::System(SystemOp::Lock))),
    rule("잠가", Make::Just(|| Command::System(SystemOp::Lock))),
    rule(
        "컴퓨터 잠가",
        Make::Just(|| Command::System(SystemOp::Lock)),
    ),
    rule(
        "다크 모드",
        Make::Just(|| Command::System(SystemOp::DarkMode(true))),
    ),
    rule(
        "라이트 모드",
        Make::Just(|| Command::System(SystemOp::DarkMode(false))),
    ),
    rule(
        "방해 금지 모드 켜",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(true))),
    ),
    rule(
        "방해 금지 모드 꺼",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(false))),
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
    rule("{} 열어", Make::Open(Opening::Opens)),
    rule("{} 열어 봐", Make::Open(Opening::Opens)),
    rule("{} 띄워", Make::Open(Opening::Opens)),
    rule("{} 켜", Make::Open(Opening::Starts)),
    rule("{} 켜 봐", Make::Open(Opening::Starts)),
    rule("{} 실행", Make::Open(Opening::Starts)),
    rule("{} 실행해", Make::Open(Opening::Starts)),
    rule("{} 실행시켜", Make::Open(Opening::Starts)),
    rule("{} 종료", Make::App(|app| Command::QuitApp(Some(app)))),
    rule("{} 꺼", Make::App(|app| Command::QuitApp(Some(app)))),
    rule("{}으로", Make::App(Command::SwitchApp)),
    rule("{}로", Make::App(Command::SwitchApp)),
    rule(
        "그건 {}이라고 해",
        Make::Words(|said| Command::Meant(bare(said))),
    ),
    rule(
        "그건 {}라고 해",
        Make::Words(|said| Command::Meant(bare(said))),
    ),
    rule(
        "그거 {}이라고 해",
        Make::Words(|said| Command::Meant(bare(said))),
    ),
    rule(
        "그거 {}라고 해",
        Make::Words(|said| Command::Meant(bare(said))),
    ),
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
