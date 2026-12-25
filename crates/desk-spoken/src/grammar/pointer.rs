//! What a hand would do with the mouse, said (ADR 0900): a click, a double click or a right click
//! where the pointer is, on a number or on what has a name; and a drag from one number to another,
//! at once or in two lines. One table per language, each saying the same commands. These rules are
//! read before the language's own, whose "{} 클릭" would take "보고서 더블" for a name.

use super::{Make, Rule, bare};
use crate::{Click, Command, Lang, Spot};

/// One language's ways to say each command, a `|` between two of them. The clicks are one, two and
/// one of the right button, in this order.
struct Said {
    /// Where the pointer is.
    here: [&'static str; 3],
    /// On a number.
    number: [&'static str; 3],
    /// On what has a name.
    named: [&'static str; 3],
    /// From one number to another.
    drag: &'static str,
    /// Take hold of a number.
    grab: &'static str,
    /// Let go at a number.
    drop: &'static str,
    /// A line for each thing said with a number or a name.
    examples: [&'static str; 6],
}

const KO: Said = Said {
    here: [
        "클릭|클릭해",
        "더블 클릭|더블 클릭해|두 번 클릭|두 번 클릭해|두 번 눌러",
        "오른쪽 클릭|오른쪽 클릭해|우클릭|우클릭해",
    ],
    number: [
        "{}번 클릭|{}번 클릭해|{}번을 클릭|{}번을 클릭해|{}번 눌러|{}번을 눌러",
        "{}번 더블 클릭|{}번 더블 클릭해|{}번을 더블 클릭|{}번을 더블 클릭해|{}번 두 번 클릭|\
         {}번 두 번 클릭해|{}번 두 번 눌러|{}번을 두 번 눌러",
        "{}번 오른쪽 클릭|{}번 오른쪽 클릭해|{}번을 오른쪽 클릭|{}번을 오른쪽 클릭해|\
         {}번에서 오른쪽 클릭|{}번 우클릭|{}번 우클릭해|{}번을 우클릭해",
    ],
    named: [
        "{} 클릭해",
        "{} 더블 클릭|{} 더블 클릭해|{} 두 번 클릭|{} 두 번 클릭해|{} 두 번 눌러",
        "{} 오른쪽 클릭|{} 오른쪽 클릭해|{} 우클릭|{} 우클릭해",
    ],
    drag: "{}번을 {}번으로 끌어|{}번을 {}번에 끌어|{}번에서 {}번으로 끌어|{}번에서 {}번까지 끌어|\
           {}번을 {}번으로 드래그|{}번에서 {}번으로 드래그|{}번에서 {}번까지 드래그|\
           {}번을 {}번으로 드래그해|{}번에서 {}번으로 드래그해|{}번에서 {}번까지 드래그해|\
           {}번을 {}번으로 옮겨|{}번을 {}번에 놓아|{}번을 {}번에 놔",
    grab: "{}번 잡아|{}번을 잡아|{}번 집어|{}번을 집어|{}번 끌어|{}번을 끌어|{}번에서 끌어|\
           {}번부터 끌어|{}번 드래그|{}번을 드래그|{}번에서 드래그|{}번부터 드래그",
    drop: "{}번에 놓아|{}번에 놔|{}번에 내려놔|{}번으로 끌어|{}번까지 끌어|{}번으로 드래그|\
           {}번까지 드래그",
    examples: [
        "3번 더블 클릭",
        "3번 오른쪽 클릭",
        "보고서 더블 클릭",
        "3번을 7번으로 끌어",
        "3번 잡아",
        "7번에 놓아",
    ],
};

const EN: Said = Said {
    here: ["click", "double click|click twice", "right click"],
    number: [
        "click number {}|click on number {}|press number {}",
        "double click on number {}|double click number {}|double click on {}|double click {}",
        "right click on number {}|right click number {}|right click on {}|right click {}",
    ],
    named: [
        "click on {}",
        "double click on {}|double click {}",
        "right click on {}|right click {}",
    ],
    drag: "drag number {} to number {}|drag from number {} to number {}|drag number {} to {}|\
           drag from {} to {}|drag {} to {}|drag number {} onto number {}|drag {} onto {}|\
           move number {} to number {}|move {} to {}",
    grab: "grab number {}|grab {}|pick up number {}|pick up {}|drag from number {}|drag from {}|\
           drag number {}|drag {}|hold number {}",
    drop: "drop on number {}|drop at number {}|drop on {}|drop at {}|drop it on number {}|\
           drop it on {}|drop it at {}|drag to number {}|drag to {}|let go at number {}|\
           let go at {}",
    examples: [
        "double click 3",
        "right click 3",
        "double click report",
        "drag 3 to 7",
        "grab 3",
        "drop on 7",
    ],
};

const JA: Said = Said {
    here: [
        "クリック|クリックして",
        "ダブルクリック|ダブルクリックして",
        "右クリック|右クリックして",
    ],
    number: [
        "{}番をクリック|{}番をクリックして|{}番クリック|{}番を押して",
        "{}番をダブルクリック|{}番をダブルクリックして|{}番ダブルクリック",
        "{}番を右クリック|{}番を右クリックして|{}番右クリック",
    ],
    named: [
        "{}をクリックして",
        "{}をダブルクリック|{}をダブルクリックして",
        "{}を右クリック|{}を右クリックして",
    ],
    drag: "{}番を{}番へドラッグ|{}番を{}番にドラッグ|{}番を{}番までドラッグ|{}番から{}番へドラッグ|\
           {}番から{}番にドラッグ|{}番から{}番までドラッグ|{}番を{}番へドラッグして|\
           {}番を{}番にドラッグして|{}番を{}番までドラッグして|{}番から{}番へドラッグして|\
           {}番から{}番までドラッグして|{}番を{}番に移して",
    grab: "{}番をつかんで|{}番を掴んで|{}番を持って|{}番をドラッグ|{}番をドラッグして|\
           {}番からドラッグ|{}番からドラッグして",
    drop: "{}番で離して|{}番ではなして|{}番に置いて|{}番にドロップ|{}番にドロップして|\
           {}番へドラッグ|{}番までドラッグ",
    examples: [
        "3番をダブルクリック",
        "3番を右クリック",
        "報告書をダブルクリック",
        "3番を7番へドラッグ",
        "3番をつかんで",
        "7番で離して",
    ],
};

const ZH: Said = Said {
    here: ["点击|单击", "双击", "右击|右键|右键点击|右键单击"],
    number: [
        "点击{}号|点击第{}个|单击{}号|单击第{}个|按下{}号|按下第{}个",
        "双击{}号|双击第{}个|双击{}|{}号双击",
        "右击{}号|右击第{}个|右击{}|右键点击{}号|右键点击第{}个|右键单击{}号|{}号右击|{}号右键",
    ],
    named: ["单击{}", "双击{}", "右击{}|右键点击{}|右键单击{}"],
    drag: "把{}号拖到{}号|将{}号拖到{}号|从{}号拖到{}号|{}号拖到{}号|把第{}个拖到第{}个|\
           把{}拖到{}|从{}拖到{}",
    grab: "抓住{}号|抓住第{}个|拿起{}号|拿起第{}个|拖动{}号|拖动第{}个|从{}号开始拖",
    drop: "放到{}号|放到第{}个|放在{}号|放在第{}个|拖到{}号|拖到第{}个",
    examples: [
        "双击3号",
        "右击3号",
        "双击报告",
        "把3号拖到7号",
        "抓住3号",
        "放到7号",
    ],
};

const FR: Said = Said {
    here: [
        "clic|clique",
        "double clic|double clique|clique deux fois",
        "clic droit|fais un clic droit",
    ],
    number: [
        "clique sur le numéro {}|clique sur le {}|clic sur le numéro {}|clic sur le {}|\
         appuie sur le numéro {}|appuie sur le {}",
        "double clic sur le numéro {}|double clic sur le {}|double clic sur {}|\
         double clique sur le numéro {}|double clique sur le {}|double clique sur {}",
        "clic droit sur le numéro {}|clic droit sur le {}|clic droit sur {}|\
         fais un clic droit sur le numéro {}|fais un clic droit sur le {}",
    ],
    named: [
        "clic sur {}",
        "double clic sur {}|double clique sur {}",
        "clic droit sur {}|fais un clic droit sur {}",
    ],
    drag: "fais glisser le numéro {} vers le numéro {}|fais glisser le numéro {} sur le numéro {}|\
           fais glisser le {} vers le {}|fais glisser le {} sur le {}|fais glisser {} vers {}|\
           fais glisser {} sur {}|glisse le {} vers le {}|glisse le {} sur le {}|\
           déplace le {} vers le {}|déplace le {} sur le {}",
    grab: "attrape le numéro {}|attrape le {}|attrape {}|prends le numéro {}|prends le {}|\
           fais glisser le numéro {}|fais glisser le {}",
    drop: "dépose sur le numéro {}|dépose sur le {}|dépose sur {}|dépose le sur le {}|\
           lâche sur le numéro {}|lâche sur le {}|lâche sur {}",
    examples: [
        "double clic sur le 3",
        "clic droit sur le 3",
        "double clic sur rapport",
        "fais glisser le 3 vers le 7",
        "attrape le 3",
        "dépose sur le 7",
    ],
};

const DE: Said = Said {
    here: [
        "klick|klicke|klicken",
        "doppelklick|doppelklicke|doppelklicken",
        "rechtsklick|rechtsklicke|rechtsklicken",
    ],
    number: [
        "klicke auf nummer {}|klicke auf die {}|klick auf nummer {}|klick auf die {}|\
         drücke nummer {}|drücke die {}|drück nummer {}|drück die {}",
        "doppelklicke auf nummer {}|doppelklicke auf die {}|doppelklicke auf {}|\
         doppelklick auf nummer {}|doppelklick auf die {}|doppelklick auf {}",
        "rechtsklicke auf nummer {}|rechtsklicke auf die {}|rechtsklicke auf {}|\
         rechtsklick auf nummer {}|rechtsklick auf die {}|rechtsklick auf {}",
    ],
    named: [
        "klicken auf {}",
        "doppelklicke auf {}|doppelklick auf {}",
        "rechtsklicke auf {}|rechtsklick auf {}",
    ],
    drag: "ziehe nummer {} auf nummer {}|zieh nummer {} auf nummer {}|ziehe die {} auf die {}|\
           zieh die {} auf die {}|ziehe von {} nach {}|zieh von {} nach {}|ziehe {} auf {}|\
           zieh {} auf {}|ziehe {} nach {}|zieh {} nach {}",
    grab: "nimm nummer {}|nimm die {}|greife nummer {}|greife die {}|greif nummer {}|\
           greif die {}|ziehe nummer {}|ziehe die {}|zieh die {}|ziehe von {}",
    drop: "lass auf nummer {} los|lass auf der {} los|lass auf {} los|lege auf nummer {} ab|\
           lege auf {} ab|leg auf {} ab|ablegen auf {}|ziehe auf {}|zieh auf {}",
    examples: [
        "Doppelklick auf 3",
        "Rechtsklick auf 3",
        "Doppelklick auf Bericht",
        "Ziehe 3 auf 7",
        "Nimm die 3",
        "Lass auf 7 los",
    ],
};

/// The rules of `lang`.
pub(super) fn rules(lang: Lang) -> Vec<Rule> {
    let said = said(lang);
    let [once, double, right] = said.number;
    let [name, name_double, name_right] = said.named;
    let [here, here_double, here_right] = said.here;
    [
        (here, Make::Just(|| Command::Click(Click::Once, Spot::Here))),
        (
            here_double,
            Make::Just(|| Command::Click(Click::Double, Spot::Here)),
        ),
        (
            here_right,
            Make::Just(|| Command::Click(Click::Right, Spot::Here)),
        ),
        (said.drag, Make::Numbers(Command::Drag)),
        (said.drop, Make::Number(Command::Drop)),
        (said.grab, Make::Number(Command::Grab)),
        // "3번 두 번 눌러" before "{}번 눌러", and a number before a name.
        (
            double,
            Make::Number(|n| Command::Click(Click::Double, Spot::Number(n))),
        ),
        (
            right,
            Make::Number(|n| Command::Click(Click::Right, Spot::Number(n))),
        ),
        (once, Make::Number(Command::Pick)),
        (
            name_double,
            Make::Words(|said| Command::Click(Click::Double, Spot::Named(bare(said)))),
        ),
        (
            name_right,
            Make::Words(|said| Command::Click(Click::Right, Spot::Named(bare(said)))),
        ),
        (name, Make::Words(|said| Command::Press(bare(said)))),
    ]
    .into_iter()
    .flat_map(|(patterns, make)| {
        patterns
            .split('|')
            .map(move |pattern| Rule { pattern, make })
    })
    .collect()
}

fn said(lang: Lang) -> &'static Said {
    match lang {
        Lang::Ko => &KO,
        Lang::En => &EN,
        Lang::Ja => &JA,
        Lang::Zh => &ZH,
        Lang::Fr => &FR,
        Lang::De => &DE,
    }
}

/// Lines that show how a number or a name is said, one for each command.
pub(super) fn examples(lang: Lang) -> &'static [&'static str] {
    &said(lang).examples
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Context, Parsed, parse};

    #[test]
    fn every_example_says_its_command_in_every_language() {
        let click = |kind| Command::Click(kind, Spot::Number(3));
        for lang in Lang::ALL {
            let said: Vec<Parsed> = examples(lang)
                .iter()
                .map(|line| parse(line, lang, &Context::default()))
                .collect();
            let Parsed::Command(Command::Click(Click::Double, Spot::Named(name))) = &said[2] else {
                panic!("{lang:?}: {:?}", said[2]);
            };
            assert!(!name.contains(' '), "{lang:?}: {name}");
            let rest = [&said[..2], &said[3..]].concat();
            let wants = [
                click(Click::Double),
                click(Click::Right),
                Command::Drag(3, 7),
                Command::Grab(3),
                Command::Drop(7),
            ];
            assert_eq!(rest, wants.map(Parsed::Command), "{lang:?}");
        }
    }

    #[test]
    fn no_way_to_say_a_thing_is_empty_or_said_twice() {
        for lang in Lang::ALL {
            let mut seen = std::collections::HashSet::new();
            for rule in rules(lang) {
                assert!(!rule.pattern.is_empty(), "{lang:?}");
                let kind = matches!(rule.make, Make::Words(_));
                assert!(
                    seen.insert((rule.pattern, kind)),
                    "{lang:?}: {}",
                    rule.pattern
                );
            }
        }
    }
}
