//! Lines that ask for several things, in the six languages. Each part is read by the crate's own
//! readers in the order the desk asks them in, and written as what it does and with what.

use std::cell::RefCell;

use super::*;
use crate::{App, Context, Pressed, everyday, opens, press, visit};

/// The apps a line may name, by what people call them.
fn context() -> Context {
    let app = |names: &str| App {
        bundle: names.split(' ').next().unwrap_or_default().to_owned(),
        names: names.split(' ').map(str::to_owned).collect(),
    };
    let apps = ["Chrome 크롬", "Slack 슬랙", "Notion 노션", "Safari 사파리"];
    Context {
        apps: apps.map(app).to_vec(),
        ..Context::default()
    }
}

/// What `part` asks for, as the desk reads it.
fn asks(part: Part<'_>) -> Option<String> {
    let Part { text, lang, whole } = part;
    let context = context();
    if let Some(said) = everyday(text, lang, &context) {
        let (_, act) = said.act.split_once('.')?;
        let on = said.on.map(|on| if on { "on" } else { "off" }.to_owned());
        let number = said.number.map(|number| number.to_string());
        let app = said.app.map(|app| app.name);
        let with = [Some(act.to_owned()), on, number, app];
        return Some(with.into_iter().flatten().collect::<Vec<_>>().join(" "));
    }
    let known = |names: &[String]| {
        let named = |app: &&App| names.iter().any(|name| app.goes_by(name));
        let app = context.apps.iter().find(named)?;
        Some(app.bundle.clone())
    };
    if let Some(app) = opens(text, lang).and_then(|said| known(&said.names)) {
        return Some(format!("open {app}"));
    }
    if let Some(page) = visit(text, lang, &|| context.apps[..1].to_vec()) {
        let site = page.url.trim_start_matches("https://").split('/').next()?;
        return match page.words {
            None => Some(format!("go {site}")),
            Some(words) => whole.then(|| format!("search {site} {words}")),
        };
    }
    let press = press(text, lang, &context).filter(|press| whole && press.plain)?;
    let (Pressed::Control(what) | Pressed::Keys(what)) = press.what;
    Some(format!("press {what}"))
}

fn read(line: &str, desk: Lang) -> Option<Vec<String>> {
    several(line, desk, &asks)
}

/// Read each line of `lines` on a desk that speaks `desk`: `line | what it asks for; and then`, with
/// nothing after the `|` where it is not several things.
fn all(desk: Lang, lines: &str) {
    let mut count = 0;
    for (line, expected) in lines.lines().filter_map(|line| line.split_once(" |")) {
        let read = read(line, desk).map(|all| all.join("; "));
        assert_eq!(
            read.as_deref().unwrap_or_default(),
            expected.trim(),
            "{line}"
        );
        count += 1;
    }
    assert!(count > 5, "{desk:?}: {count} lines");
}

#[test]
fn korean() {
    all(
        Lang::Ko,
        "\
크롬 닫고 슬랙 열어 줘 | window.close 1 Chrome; open Slack
에리스, 크롬 닫고 나서 슬랙 좀 열어 줄래? | window.close 1 Chrome; open Slack
크롬 닫고 난 다음에 슬랙 열어 줘 | window.close 1 Chrome; open Slack
크롬 닫은 다음에 슬랙 열어 줘 | window.close 1 Chrome; open Slack
새 탭 연 다음 새로고침 해 줘 | tab.new; reload
크롬 닫아 줘. 그리고 슬랙 열어 줘. | window.close 1 Chrome; open Slack
크롬 닫아 줘 슬랙 열어 줘 | window.close 1 Chrome; open Slack
먼저 크롬 닫고 그다음에 슬랙 열어 줘 | window.close 1 Chrome; open Slack
크롬 먼저 닫고 슬랙 열어 줘 | window.close 1 Chrome; open Slack
슬랙 먼저 연 다음에 크롬 열어 줘 | open Slack; open Chrome
크롬닫고 슬랙열어줘 | window.close 1 Chrome; open Slack
크롬끄고 슬랙 켜 줘 | quit Chrome; open Slack
전체 선택하고 복사해 줘 | select-all; copy
전체 선택해서 복사해 줘 | select-all; copy
와이파이 끄고 볼륨 50으로 해 줘 | wifi off; volume.set 50
와이파이랑 블루투스 꺼 줘 | wifi off; bluetooth off
와이파이하고 블루투스를 꺼 줘 | wifi off; bluetooth off
크롬이랑 슬랙이랑 노션 열어 줘 | open Chrome; open Slack; open Notion
Slack이랑 Safari랑 Notion 열어 줘 | open Slack; open Safari; open Notion
크롬, 슬랙, 노션 열어 줘 | open Chrome; open Slack; open Notion
크롬이랑 슬랙이랑 노션이랑 사파리 열어 줘 | open Chrome; open Slack; open Notion; open Safari
크롬, 슬랙 닫고 노션 열어 줘 | window.close 1 Chrome; window.close 1 Slack; open Notion
크롬과 사파리 및 슬랙 열어 줘 | open Chrome; open Safari; open Slack
크롬 창이랑 슬랙 창 닫아 줘 | window.close Chrome; window.close Slack
크롬이랑 사파리 새 탭 열어 줘 | tab.new Chrome; tab.new Safari
크롬 왼쪽에 놓고 슬랙 오른쪽에 놔 줘 | place.left-half Chrome; place.right-half Slack
소리 키우고 화면 캡처하고 크롬 최소화해 줘 | volume.up; screenshot; window.minimize Chrome
슬랙 열고 유튜브에서 고양이 검색해 줘 | open Slack; search www.youtube.com 고양이
네이버랑 네이버 지도 열어 줘 | go www.naver.com; go map.naver.com
저장 누르고 닫기 눌러 줘 | press 저장; press 닫기
뒤로 가고 로그인 눌러 줘 | back; press 로그인
스크롤 내리고 더보기 눌러 줘 | scroll.down; press 더보기
크롬에서 복사하고 슬랙에 붙여넣어 줘 | copy Chrome; paste Slack
크롬은 왼쪽에, 슬랙은 오른쪽에 놔 줘 | place.left-half Chrome; place.right-half Slack
크롬 닫고 어제 보던 기사 찾아 줘 |
새 탭 열어서 어제 보던 기사 찾아 줘 |
크롬 말고 슬랙 열어 줘 |
크롬 닫지 말고 슬랙 열어 줘 |
크롬 열고 닫아 줘 |
크롬 닫고 슬랙 열었어? |
크롬 닫고 슬랙 열어? |
크롬 닫고 슬랙 열어 줄래? | window.close 1 Chrome; open Slack
크롬 닫고 슬랙 열면 어떨까 |
크롬이나 슬랙 열어 줘 |
이름이랑 주소 눌러 줘 |
소금이랑 후추 검색해 줘 |
광고 닫아 줘 |
크롬 닫고 |
새 탭 열고 새 탭 열어 줘 |",
    );
}

#[test]
fn english() {
    all(
        Lang::En,
        "\
close Chrome and open Slack | window.close 1 Chrome; open Slack
Close Chrome, and then open Slack. | window.close 1 Chrome; open Slack
Could you close Chrome then open Slack for me? | window.close 1 Chrome; open Slack
close Chrome. After that, open Slack | window.close 1 Chrome; open Slack
first close Chrome, then open Slack | window.close 1 Chrome; open Slack
open Slack and Notion | open Slack; open Notion
open Chrome, Slack, and Notion | open Chrome; open Slack; open Notion
open Slack & Notion | open Slack; open Notion
turn off wifi and bluetooth | wifi off; bluetooth off
turn wifi and bluetooth off | wifi off; bluetooth off
turn wifi, bluetooth and the sound off | wifi off; bluetooth off; mute
turn wifi and bluetooth off, open Slack, Notion and Safari | wifi off; bluetooth off; open Slack; open Notion; open Safari
turn the wifi off and bluetooth on | wifi off; bluetooth on
put Chrome on the left and Slack on the right | place.left-half Chrome; place.right-half Slack
select all and copy | select-all; copy
set the volume to 30 and brightness to 50 | volume.set 30; brightness 50
go back and reload in Chrome | back; reload Chrome
open YouTube and YouTube Music | go www.youtube.com; go music.youtube.com
open Google Maps and Drive | go www.google.com; go drive.google.com
open Slack and search YouTube for cats | open Slack; search www.youtube.com cats
press Save then click Close | press Save; press Close
copy in Chrome and paste it into Slack | copy Chrome; paste Slack
close Chrome and find me a hotel |
open Chrome or Slack |
open Slack but not Notion |
don't open Slack and Notion |
press Enter then Escape |
close Chrome and it |
and open Slack |
open Slack and |
open Slack and Slack |
close Chrome and open Slack? |
is Chrome open and Slack closed? |",
    );
}

#[test]
fn french_and_german() {
    all(
        Lang::Fr,
        "\
ferme Chrome et ouvre Slack | window.close 1 Chrome; open Slack
D'abord ferme Chrome, puis ouvre Slack s'il te plaît | window.close 1 Chrome; open Slack
ouvre Slack et Notion | open Slack; open Notion
coupe le wifi et le bluetooth | wifi off; bluetooth off
mets Chrome à gauche et Slack à droite | place.left-half Chrome; place.right-half Slack
copie dans Chrome et colle dans Slack | copy Chrome; paste Slack
open Slack and Notion | open Slack; open Notion
ferme Chrome et dis-moi l'heure |",
    );
    all(
        Lang::De,
        "\
schließe Chrome und öffne Slack | window.close 1 Chrome; open Slack
Zuerst Chrome schließen, danach Slack öffnen | window.close 1 Chrome; open Slack
Öffne Slack und Notion | open Slack; open Notion
schalte das WLAN und Bluetooth aus | wifi off; bluetooth off
schalte WLAN aus und Bluetooth ein | wifi off; bluetooth on
schalte WLAN und Bluetooth aus und öffne Slack und Notion | wifi off; bluetooth off; open Slack; open Notion
WLAN und Bluetooth ausschalten | wifi off; bluetooth off
schiebe Chrome nach links und dann Slack nach rechts | place.left-half Chrome; place.right-half Slack
kopiere in Chrome und füge es in Slack ein | copy Chrome; paste Slack
schließe Chrome und sag mir die Uhrzeit |",
    );
}

#[test]
fn japanese_and_chinese() {
    all(
        Lang::Ja,
        "\
Chromeを閉じてSlackを開いて | window.close 1 Chrome; open Slack
Chromeを閉じてから、Slackを開いてください | window.close 1 Chrome; open Slack
Chromeを閉じて。それからSlackを開いて。 | window.close 1 Chrome; open Slack
まずChromeを閉じて、次にSlackを開いて | window.close 1 Chrome; open Slack
SlackとNotionを開いて | open Slack; open Notion
Slack、Notion、Chromeを開いて | open Slack; open Notion; open Chrome
Chromeを閉じて、SlackとNotionを開いて | window.close 1 Chrome; open Slack; open Notion
wifiとbluetoothをオフにして | wifi off; bluetooth off
全部選択してコピーして | select-all; copy
Chromeを左に置いてSlackを右に置いて | place.left-half Chrome; place.right-half Slack
Chromeは左に、Slackは右に置いて | place.left-half Chrome; place.right-half Slack
戻ってログインを押して | back; press ログイン
もっと下にスクロールして |
Chromeを閉じて昨日の記事を探して |",
    );
    all(
        Lang::Zh,
        "\
先关闭Chrome，再打开Slack | window.close 1 Chrome; open Slack
关闭Chrome然后打开Slack | window.close 1 Chrome; open Slack
打开Slack和Notion | open Slack; open Notion
打开Slack、Notion和Chrome | open Slack; open Notion; open Chrome
把wifi和蓝牙关掉 | wifi off; bluetooth off
把Slack、Notion和Chrome关掉 | window.close 1 Slack; window.close 1 Notion; window.close 1 Chrome
关闭Chrome，打开Slack和Notion，然后把wifi关掉 | window.close 1 Chrome; open Slack; open Notion; wifi off
关掉wifi和蓝牙 | wifi off; bluetooth off
请全选并复制 | select-all; copy
把Chrome放到左边，把Slack放到右边 | place.left-half Chrome; place.right-half Slack
在Chrome里复制，然后粘贴到Slack里 | copy Chrome; paste Slack
关闭Chrome然后告诉我时间 |",
    );
}

#[test]
fn a_long_line_or_one_of_many_parts_is_a_task() {
    let five = "크롬 닫고 슬랙 열고 와이파이 끄고 볼륨 키우고 화면 캡처해 줘";
    assert_eq!(read(five, Lang::Ko).map(|all| all.len()), Some(MOST));
    let six = format!("블루투스 끄고 {five}");
    assert_eq!(read(&six, Lang::Ko), None);
    let long = format!("크롬 닫고 {}슬랙 열어 줘", "좀 ".repeat(LONG));
    assert_eq!(read(&long, Lang::Ko), None);
    for line in [
        "",
        " ",
        "고",
        "그리고",
        ",",
        "크롬 닫아 줘",
        "and",
        "と",
        "和",
        "?",
        "👍 👍",
    ] {
        for desk in Lang::ALL {
            assert_eq!(read(line, desk), None, "{line} on {desk:?}");
        }
    }
}

#[test]
fn a_line_that_may_be_cut_in_two_ways_asks_for_what_both_do_or_for_nothing() {
    let known = |all: &'static [&'static str]| {
        move |part: Part<'_>| all.iter().position(|name| *name == part.text)
    };
    let line = "open A and B and C";
    // One app is called "A and B", and one "B and C".
    let both = known(&["open A and B", "open C", "open A", "open B and C"]);
    assert_eq!(several(line, Lang::En, &both), None);
    let one = known(&["open A and B", "open C", "open A", "open B"]);
    assert_eq!(several(line, Lang::En, &one), Some(vec![0, 1]));
    let none = known(&["open C", "open B", "open A"]);
    assert_eq!(several(line, Lang::En, &none), Some(vec![2, 1, 0]));
}

#[test]
fn a_line_of_talk_is_asked_about_a_few_times_and_no_text_twice() {
    for (line, desk, most) in [
        (
            "오늘 점심 먹고 산책하고 와서 책 좀 읽으려고 하는데 뭐 읽을까",
            Lang::Ko,
            6,
        ),
        (
            "I went to the store and bought some milk, eggs and bread, and then I came home and cooked",
            Lang::En,
            READS,
        ),
        (
            "昨日は友達と映画を見て、それからご飯を食べて帰りました",
            Lang::Ja,
            6,
        ),
        (
            "帮我写一封邮件，然后发给小王和小李，再把会议时间改到下午，并且告诉我结果",
            Lang::Zh,
            READS,
        ),
    ] {
        let texts = RefCell::new(Vec::new());
        let read = several(line, desk, &|part: Part<'_>| {
            texts.borrow_mut().push((part.text.to_owned(), part.whole));
            asks(part)
        });
        assert_eq!(read, None, "{line}");
        let mut texts = texts.into_inner();
        assert!(
            texts.len() <= most,
            "{line}: {} times: {texts:?}",
            texts.len()
        );
        texts.sort();
        let all = texts.len();
        texts.dedup();
        assert_eq!(texts.len(), all, "{line}: {texts:?}");
    }
}

#[test]
fn a_line_with_too_much_in_it_to_be_read_to_its_end_asks_for_nothing() {
    let read = |rest: &str| {
        let ask = |part: Part<'_>| match part.text {
            "打开A" => Some("A"),
            text => (text == rest).then_some("rest"),
        };
        several(&format!("打开A，{rest}"), Lang::Zh, &ask)
    };
    assert_eq!(read("听歌，看书"), Some(vec!["A", "rest"]));
    let talk = "说来话长以后有空的时候慢慢聊吧";
    assert_eq!(read(&[talk; 6].join("，")), None);
}

#[test]
fn no_word_of_latin_letters_is_cut() {
    let texts = RefCell::new(Vec::new());
    several("打开Slack和Notion", Lang::Zh, &|part: Part<'_>| {
        texts.borrow_mut().push(part.text.to_owned());
        (part.text == "打开Slack").then_some(())
    });
    let texts = texts.into_inner();
    assert_eq!(texts, ["打开Slack", "Notion", "打开Notion", "打Notion"]);
}
