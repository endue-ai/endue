//! Several acts of one line, done in their order, each where the line means it.

use std::sync::Arc;

use desk_intent::Decision;
use desk_intent::fake::FakeDecisions;

use super::page_desk::{CHROMES, SLACKS, me};
use super::quick_desk::MODEL;
use super::rig::*;

#[test]
fn each_is_done_in_the_lines_order_in_every_language() {
    let rig = Rig::new("several-acts");
    rig.all(
        "다 했어요.",
        "\
와이파이랑 블루투스 꺼 줘 | wifi false; bluetooth false
에리스, 와이파이 끄고 볼륨 삼십으로 해 줘 | wifi false; volume 30
소리 키우고 화면 캡처하고 크롬 최소화해 줘 | volume 10; screenshot; window minimize 501
크롬 왼쪽에 놓고 슬랙 오른쪽에 놔 줘 | place Google Chrome left-half; place Slack right-half
새 탭 열고 맨 아래로 내려 줘 | do 501 tab.new; scroll 501 bottom
슬랙에서 맨 위로 올리고 크롬에서 새로고침해 줘 | scroll 502 top; do 501 reload",
    );
    for (language, said, lines) in [
        (
            "en",
            "All done.",
            "\
turn off wifi and bluetooth | wifi false; bluetooth false
turn the wifi off and then set the volume to 30 | wifi false; volume 30
put Chrome on the left and Slack on the right | place Google Chrome left-half; place Slack right-half
go back and reload in Chrome | do 501 back; do 501 reload",
        ),
        (
            "ja",
            "全部できました。",
            "\
wifiとbluetoothをオフにして | wifi false; bluetooth false
Chromeを左に置いてSlackを右に置いて | place Google Chrome left-half; place Slack right-half",
        ),
        (
            "zh",
            "都做好了。",
            "\
把wifi和蓝牙关掉 | wifi false; bluetooth false
把Chrome放到左边，把Slack放到右边 | place Google Chrome left-half; place Slack right-half",
        ),
        (
            "fr",
            "Tout est fait.",
            "\
coupe le wifi et le bluetooth | wifi false; bluetooth false
mets Chrome à gauche et Slack à droite | place Google Chrome left-half; place Slack right-half",
        ),
        (
            "de",
            "Alles erledigt.",
            "\
schalte das WLAN und Bluetooth aus | wifi false; bluetooth false
schiebe Chrome nach links und dann Slack nach rechts | place Google Chrome left-half; place Slack right-half",
        ),
    ] {
        rig.speaks(language);
        rig.all(said, lines);
    }
}

#[test]
fn what_is_closed_is_gone_before_the_next_is_done() {
    for (at, (said, line)) in [
        (
            "다 했어요.",
            "크롬 닫고 슬랙 열어 줘 | window close 501; open Slack",
        ),
        (
            "다 했어요.",
            "크롬 끄고 슬랙 열어 줘 | quit 501; open Slack",
        ),
        (
            "All done.",
            "close Chrome and open Slack | window close 501; open Slack",
        ),
        (
            "全部できました。",
            "Chromeを閉じてSlackを開いて | window close 501; open Slack",
        ),
        (
            "都做好了。",
            "先关闭Chrome，再打开Slack | window close 501; open Slack",
        ),
    ]
    .into_iter()
    .enumerate()
    {
        let rig = Rig::new(&format!("several-closed-{at}"));
        rig.all(said, line);
        let running = rig.desk.computer.running();
        let front = running.iter().find(|app| app.active).unwrap();
        assert_eq!(front.pid, SLACKS, "{line}");
    }
}

#[test]
fn the_same_holds_while_the_person_is_at_the_desk() {
    let rig = Rig::before("several-desk", me(), None);
    rig.all(
        "다 했어요.",
        "\
크롬에서 새 탭 열고 맨 아래로 내려 줘 | do 501 tab.new; scroll 501 bottom
크롬 닫고 슬랙 열어 줘 | window close 501; open Slack",
    );
}

#[test]
fn the_decision_model_is_asked_nothing_of_it() {
    let answer = Decision::picked(MODEL, &[("action", "system.lock", 0.99)]);
    let decisions = Arc::new(FakeDecisions::answering(answer));
    let rig = Rig::before("several-model", CHROMES, Some(Arc::clone(&decisions)));
    rig.all(
        "다 했어요.",
        "와이파이랑 블루투스 꺼 줘 | wifi false; bluetooth false",
    );
    assert_eq!(decisions.asked().len(), 0);
}
