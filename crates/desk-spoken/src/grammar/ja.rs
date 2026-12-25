//! The Japanese rules. Every language's file says the same commands (a test compares them): a
//! new command is a row in each. Lines come with or without spaces;
//! plain forms, as said to an assistant: 止めて, スラックを開いて.

use super::{Make, Rule, bare};
use crate::{Amount, Command, Dir, FixOp, ListenOp, Opening, SystemOp, WindowOp};

const fn rule(pattern: &'static str, make: Make) -> Rule {
    Rule { pattern, make }
}

pub(super) const RULES: &[Rule] = &[
    rule("止めて", Make::Just(|| Command::Stop)),
    rule("ストップ", Make::Just(|| Command::Stop)),
    rule("やめて", Make::Just(|| Command::Stop)),
    rule("全部止めて", Make::Just(|| Command::StopAll)),
    rule("全部ストップ", Make::Just(|| Command::StopAll)),
    rule("すべて止めて", Make::Just(|| Command::StopAll)),
    rule("全部やめて", Make::Just(|| Command::StopAll)),
    rule("再開して", Make::Just(|| Command::ResumeAll)),
    rule("全部再開して", Make::Just(|| Command::ResumeAll)),
    rule("すべて再開して", Make::Just(|| Command::ResumeAll)),
    rule("再開", Make::Just(|| Command::ResumeAll)),
    rule("続けて", Make::Just(|| Command::GoOn)),
    rule("続きを話して", Make::Just(|| Command::GoOn)),
    rule("もう一度言って", Make::Just(|| Command::SayAgain)),
    rule("もう一回言って", Make::Just(|| Command::SayAgain)),
    rule("キャンセル", Make::Just(|| Command::Cancel)),
    rule("取り消して", Make::Just(|| Command::Undo)),
    rule("今のを取り消して", Make::Just(|| Command::Undo)),
    rule("番号", Make::Just(|| Command::ShowNumbers)),
    rule("番号を表示", Make::Just(|| Command::ShowNumbers)),
    rule("グリッド", Make::Just(|| Command::ShowGrid)),
    rule("グリッドを表示", Make::Just(|| Command::ShowGrid)),
    rule(
        "下へ",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Step)),
    ),
    rule(
        "下にスクロール",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Step)),
    ),
    rule(
        "上へ",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Step)),
    ),
    rule(
        "上にスクロール",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Step)),
    ),
    rule(
        "一番下へ",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::End)),
    ),
    rule(
        "一番上へ",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::End)),
    ),
    rule(
        "どんどん下へ",
        Make::Just(|| Command::Scroll(Dir::Down, Amount::Keep)),
    ),
    rule(
        "どんどん上へ",
        Make::Just(|| Command::Scroll(Dir::Up, Amount::Keep)),
    ),
    rule("もっと", Make::Just(|| Command::More)),
    rule("もう一回", Make::Just(|| Command::More)),
    rule("左半分", Make::Just(|| Command::Window(WindowOp::LeftHalf))),
    rule(
        "右半分",
        Make::Just(|| Command::Window(WindowOp::RightHalf)),
    ),
    rule("全画面", Make::Just(|| Command::Window(WindowOp::Full))),
    rule(
        "フルスクリーン",
        Make::Just(|| Command::Window(WindowOp::Full)),
    ),
    rule(
        "次のウインドウ",
        Make::Just(|| Command::Window(WindowOp::Next)),
    ),
    rule(
        "前のウインドウ",
        Make::Just(|| Command::Window(WindowOp::Previous)),
    ),
    rule("閉じて", Make::Just(|| Command::Window(WindowOp::Close))),
    rule(
        "ウインドウを閉じて",
        Make::Just(|| Command::Window(WindowOp::Close)),
    ),
    rule("最小化", Make::Just(|| Command::Window(WindowOp::Minimize))),
    rule("このアプリを終了", Make::Just(|| Command::QuitApp(None))),
    rule("コピー", Make::Just(|| Command::Keys("cmd+c".into()))),
    rule("ペースト", Make::Just(|| Command::Keys("cmd+v".into()))),
    rule("貼り付け", Make::Just(|| Command::Keys("cmd+v".into()))),
    rule("カット", Make::Just(|| Command::Keys("cmd+x".into()))),
    rule("切り取り", Make::Just(|| Command::Keys("cmd+x".into()))),
    rule("元に戻す", Make::Just(|| Command::Keys("cmd+z".into()))),
    rule(
        "やり直す",
        Make::Just(|| Command::Keys("cmd+shift+z".into())),
    ),
    rule("すべて選択", Make::Just(|| Command::Keys("cmd+a".into()))),
    rule("全部選択", Make::Just(|| Command::Keys("cmd+a".into()))),
    rule("保存", Make::Just(|| Command::Keys("cmd+s".into()))),
    rule("音声入力", Make::Just(|| Command::Dictation(true))),
    rule("音声入力開始", Make::Just(|| Command::Dictation(true))),
    rule("音声入力終了", Make::Just(|| Command::Dictation(false))),
    rule(
        "その文を消して",
        Make::Just(|| Command::Fix(FixOp::DeleteSentence)),
    ),
    rule(
        "最後の単語をもう一度",
        Make::Just(|| Command::Fix(FixOp::RetryWord)),
    ),
    rule(
        "音量を上げて",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "音を大きく",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "音量を下げて",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "音を小さく",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule("音を消して", Make::Just(|| Command::System(SystemOp::Mute))),
    rule("明るく", Make::Just(|| Command::System(SystemOp::Brighter))),
    rule("暗く", Make::Just(|| Command::System(SystemOp::Dimmer))),
    rule(
        "画面をロック",
        Make::Just(|| Command::System(SystemOp::Lock)),
    ),
    rule(
        "スクリーンショット",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "スクショ",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    // #1259: other ways to say the system commands above.
    rule(
        "スクショ撮って",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "スクショを撮って",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "スクリーンショットを撮って",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "画面キャプチャ",
        Make::Just(|| Command::System(SystemOp::Screenshot)),
    ),
    rule(
        "ボリュームを上げて",
        Make::Just(|| Command::System(SystemOp::VolumeUp)),
    ),
    rule(
        "ボリュームを下げて",
        Make::Just(|| Command::System(SystemOp::VolumeDown)),
    ),
    rule(
        "画面を明るく",
        Make::Just(|| Command::System(SystemOp::Brighter)),
    ),
    rule(
        "画面を暗く",
        Make::Just(|| Command::System(SystemOp::Dimmer)),
    ),
    rule("ロックして", Make::Just(|| Command::System(SystemOp::Lock))),
    rule(
        "ダークモード",
        Make::Just(|| Command::System(SystemOp::DarkMode(true))),
    ),
    rule(
        "ライトモード",
        Make::Just(|| Command::System(SystemOp::DarkMode(false))),
    ),
    rule(
        "おやすみモードをオン",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(true))),
    ),
    rule(
        "おやすみモードをオフ",
        Make::Just(|| Command::System(SystemOp::DoNotDisturb(false))),
    ),
    rule(
        "ダークモードをオン",
        Make::Just(|| Command::System(SystemOp::DarkMode(true))),
    ),
    rule(
        "ダークモードをオフ",
        Make::Just(|| Command::System(SystemOp::DarkMode(false))),
    ),
    rule("再起動", Make::Just(|| Command::System(SystemOp::Restart))),
    rule(
        "ログアウト",
        Make::Just(|| Command::System(SystemOp::LogOut)),
    ),
    rule(
        "エリス休んで",
        Make::Just(|| Command::Listen(ListenOp::Rest)),
    ),
    rule("休んで", Make::Just(|| Command::Listen(ListenOp::Rest))),
    rule("エリス", Make::Just(|| Command::Listen(ListenOp::Wake))),
    rule("eris", Make::Just(|| Command::Listen(ListenOp::Wake))),
    rule(
        "何て聞こえた",
        Make::Just(|| Command::Listen(ListenOp::WhatHeard)),
    ),
    rule(
        "何が言える",
        Make::Just(|| Command::Listen(ListenOp::WhatCanISay)),
    ),
    rule(
        "新しいタブ",
        Make::Just(|| Command::Verb("tab.new".into(), None)),
    ),
    rule(
        "タブを閉じて",
        Make::Just(|| Command::Verb("tab.close".into(), None)),
    ),
    rule(
        "次のタブ",
        Make::Just(|| Command::Verb("tab.next".into(), None)),
    ),
    rule(
        "前のタブ",
        Make::Just(|| Command::Verb("tab.previous".into(), None)),
    ),
    rule("戻る", Make::Just(|| Command::Verb("back".into(), None))),
    rule("進む", Make::Just(|| Command::Verb("forward".into(), None))),
    rule(
        "再読み込み",
        Make::Just(|| Command::Verb("reload".into(), None)),
    ),
    rule(
        "新規メッセージ",
        Make::Just(|| Command::Verb("new".into(), None)),
    ),
    rule("新規作成", Make::Just(|| Command::Verb("new".into(), None))),
    rule("返信", Make::Just(|| Command::Verb("reply".into(), None))),
    rule("送信", Make::Just(|| Command::Verb("send".into(), None))),
    rule(
        "ミュート",
        Make::Just(|| Command::Verb("mute".into(), None)),
    ),
    rule(
        "カメラ",
        Make::Just(|| Command::Verb("camera".into(), None)),
    ),
    rule(
        "会議を退出",
        Make::Just(|| Command::Verb("leave".into(), None)),
    ),
    rule("再生", Make::Just(|| Command::Verb("play".into(), None))),
    rule(
        "一時停止",
        Make::Just(|| Command::Verb("play".into(), None)),
    ),
    rule("次の曲", Make::Just(|| Command::Verb("next".into(), None))),
    rule(
        "前の曲",
        Make::Just(|| Command::Verb("previous".into(), None)),
    ),
    rule("{}番", Make::Number(Command::Pick)),
    rule("{}", Make::Number(Command::Pick)),
    rule("{}を開いて", Make::Open(Opening::Opens)),
    rule("{}開いて", Make::Open(Opening::Opens)),
    rule("{}を起動", Make::Open(Opening::Launches)),
    rule("{}を起動して", Make::Open(Opening::Launches)),
    rule("{}を立ち上げて", Make::Open(Opening::Launches)),
    rule("{}を終了", Make::App(|app| Command::QuitApp(Some(app)))),
    rule("{}に切り替えて", Make::App(Command::SwitchApp)),
    rule(
        "それは{}って言って",
        Make::Words(|said| Command::Meant(bare(said))),
    ),
    rule(
        "{}って言ったんだよ",
        Make::Words(|said| Command::Meant(bare(said))),
    ),
    rule("{}を押して", Make::Words(|said| Command::Press(bare(said)))),
    rule(
        "{}をクリック",
        Make::Words(|said| Command::Press(bare(said))),
    ),
    rule("{}と入力", Make::Words(Command::Type)),
    rule(
        "{}に移動",
        Make::Words(|said| Command::Verb("go".into(), Some(bare(said)))),
    ),
    rule(
        "{}を検索",
        Make::Words(|said| Command::Verb("find".into(), Some(bare(said)))),
    ),
];
