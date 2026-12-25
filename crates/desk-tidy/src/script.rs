//! What a line is written with and in what language, which says in what language a note of it is to be.

use std::collections::BTreeSet;

/// The script most letters of a text are of.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Script {
    Latin,
    Hangul,
    Kana,
    Han,
    None,
}

/// The languages a line is told apart in. A text in Latin letters that is neither French nor German is
/// `Latin`: English, or one the desk does not speak.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Tongue {
    Korean,
    Japanese,
    Chinese,
    French,
    German,
    Latin,
}

/// Small words that tell German, French and English apart.
const GERMAN: &str = " ich du er wir ihr mein meine meinen meinem meiner dein deine deinen uns unser \
    unsere unserem den dem der das die ein eine einen einem einer und oder aber nicht kein keine keinen \
    nie immer ist bin sind habe haben wird kann soll muss heißt mit für im ins zu zur zum vom beim auf \
    nach von aus bei seit über vor ab wenn weil dass mir mich dir dich bitte jetzt heute morgen noch \
    schon sehr auch nur alle jede jeden wie viel viele wer wo wann welche dort öffne zeig mach schreib \
    schick such suche leg stell spiel ruf sag kannst etwas lieber morgens vormittags mittags nachmittags \
    abends nachts grundsätzlich ";
const FRENCH: &str = " je j tu il elle nous vous ils mon ma mes ton ta tes sa ses le les l un une du au \
    aux et est suis ai ne pas jamais toujours qui quoi quel quelle quand où pour dans avec sur sans chez \
    ce cet cette ces c qu à moi toi très aussi mais ou tout tous combien pourquoi ouvre montre mets \
    envoie écris cherche joue appelle dis peux quelque demain soir matin midi après plutôt ici plaît ";
const ENGLISH: &str = " i the is are my you your he she we they our it its this that these and of to for \
    with from at by not don t s ll ve when what where who how please always never every have has do does \
    can could would should be about there any some up out off open show find send play turn call write \
    tell ";
/// Those that are no name and no loan elsewhere: one is enough where nothing speaks for another language.
const SURE: &str = " ich wir mein meine und nicht kein keine je j tu nous vous mes pas ";
/// The letters only German has of the three, and those only French has.
const GERMAN_LETTERS: [char; 4] = ['ä', 'ö', 'ü', 'ß'];
const FRENCH_LETTERS: [char; 13] = [
    'à', 'â', 'ç', 'è', 'é', 'ê', 'ë', 'î', 'ï', 'ô', 'ù', 'û', 'œ',
];

impl Script {
    /// A text with a Korean or a Japanese letter is of that script, whatever names stand in it.
    pub fn of(text: &str) -> Self {
        let has = |test: fn(char) -> bool| text.chars().any(test);
        if has(|c| matches!(c, '\u{ac00}'..='\u{d7a3}' | '\u{3131}'..='\u{318e}')) {
            Self::Hangul
        } else if has(|c| matches!(c, '\u{3041}'..='\u{30ff}')) {
            Self::Kana
        } else if has(is_han) {
            Self::Han
        } else if has(char::is_alphabetic) {
            Self::Latin
        } else {
            Self::None
        }
    }

    /// Whether a note in script `note` is in the language of a line in this one. A short Japanese one
    /// may have no kana: 四人家族.
    pub fn takes(self, note: Self) -> bool {
        self == note || (self == Self::Kana && note == Self::Han)
    }
}

fn is_han(c: char) -> bool {
    matches!(c, '\u{4e00}'..='\u{9fff}' | '\u{3400}'..='\u{4dbf}')
}

impl Tongue {
    pub fn of(text: &str) -> Self {
        match Script::of(text) {
            Script::Hangul => Self::Korean,
            Script::Kana => Self::Japanese,
            Script::Han => Self::Chinese,
            Script::Latin | Script::None => Self::in_latin_letters(text),
        }
    }

    /// The language most of the small words are of. A single one may be a name or a loan, but for those
    /// that are `SURE`, and so may they be where another language has as many.
    fn in_latin_letters(text: &str) -> Self {
        let lower = text.to_lowercase();
        let said = lower
            .split(|c: char| !c.is_alphabetic())
            .filter(|word| !word.is_empty());
        let said: BTreeSet<String> = said.map(|word| format!(" {word} ")).collect();
        let of = |words: &str, letters: &[char]| {
            let words = said
                .iter()
                .filter(|word| words.contains(word.as_str()))
                .count();
            words + usize::from(lower.contains(letters))
        };
        let german = of(GERMAN, &GERMAN_LETTERS);
        let french = of(FRENCH, &FRENCH_LETTERS);
        let english = of(ENGLISH, &[]);
        let sure = said.iter().any(|word| SURE.contains(word.as_str()));
        let least = if sure { 1 } else { 2 };
        if german >= least && german > french.max(english) {
            Self::German
        } else if french >= least && french > german.max(english) {
            Self::French
        } else {
            Self::Latin
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_is_of_the_script_that_tells_its_language() {
        for (text, script) in [
            ("나 iPhone 써", Script::Hangul),
            ("iPhoneを使ってる", Script::Kana),
            ("我用 iPhone", Script::Han),
            ("Je suis végétarien", Script::Latin),
            ("12:30", Script::None),
        ] {
            assert_eq!(Script::of(text), script, "{text}");
        }
        assert!(Script::Kana.takes(Script::Han));
        assert!(!Script::Han.takes(Script::Kana) && !Script::Han.takes(Script::Hangul));
    }

    #[test]
    fn a_language_in_latin_letters_is_told_by_its_small_words() {
        for (text, tongue) in [
            ("Mein Hund heißt Bruno", Tongue::German),
            ("Ich vertrage keine Laktose", Tongue::German),
            ("Besprechungen lieber nachmittags", Tongue::German),
            ("Termine grundsätzlich vormittags", Tongue::German),
            ("Je suis à Bonn", Tongue::French),
            ("J'habite Nantes", Tongue::French),
            ("Réunions plutôt l'après-midi", Tongue::French),
            ("Email J about the plan", Tongue::Latin),
            ("Traduis en anglais : j'habite à Nantes", Tongue::French),
            ("I study at MIT", Tongue::Latin),
            ("I like the film Je suis Charlie", Tongue::Latin),
            (
                "Vivo en Madrid y trabajo en la biblioteca de la universidad",
                Tongue::Latin,
            ),
            ("Der Spiegel, every morning", Tongue::Latin),
            ("나는 der Tagesspiegel und das Magazin 읽어", Tongue::Korean),
            (
                "Leg Bildschirmfotos immer im Ordner Arbeit ab",
                Tongue::German,
            ),
            ("Wie viele Kalorien hat eine Avocado?", Tongue::German),
            (
                "Schreib Dana: Ich arbeite seit zehn Jahren hier",
                Tongue::German,
            ),
            ("Öffne Spotify", Tongue::German),
            ("Ich hasse Koriander", Tongue::German),
            ("Suche ein Restaurant in Bonn", Tongue::German),
            ("Freitags bin ich im Homeoffice", Tongue::German),
            ("Meine Schwester wohnt über dem Café", Tongue::German),
            ("Range les captures dans le dossier Travail", Tongue::French),
            ("Écris à Dana que j'arrive", Tongue::French),
            ("Coupe le son après minuit", Tongue::French),
            ("Tu parles trop fort", Tongue::French),
            ("My leg hurts, book the doctor", Tongue::Latin),
            ("Open the AI app", Tongue::Latin),
            ("AI news", Tongue::Latin),
            ("I'd die for a croissant", Tongue::Latin),
            ("Order at Chez Nous for tonight", Tongue::Latin),
            ("Put Beyoncé on when I cook", Tongue::Latin),
            ("Book the Café Über for my mother and me", Tongue::Latin),
            ("", Tongue::Latin),
        ] {
            assert_eq!(Tongue::of(text), tongue, "{text}");
        }
    }

    /// Of every line of the exam but those in English, of which nothing is told.
    #[test]
    fn the_lines_of_the_exam_are_of_their_language() {
        let lines = include_str!("../exam/lines.txt").lines();
        for line in lines.filter(|line| !line.is_empty() && !line.starts_with('#')) {
            let (language, rest) = line.split_once(' ').expect("a language");
            let said = rest.split("=>").next().expect("a line");
            let tongue = match language {
                "ko" => Tongue::Korean,
                "ja" => Tongue::Japanese,
                "zh" => Tongue::Chinese,
                "fr" => Tongue::French,
                "de" => Tongue::German,
                _ => Tongue::Latin,
            };
            assert_eq!(Tongue::of(said), tongue, "{said}");
        }
    }
}
