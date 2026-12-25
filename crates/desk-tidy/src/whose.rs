//! Whether two notes are of the same people, by the words a model tells them with: what is so of a
//! daughter is no news of a son, and none of the person themself.

/// Words for those a person has about them, in English, which the model tells every note in: a row has
/// those for one. "Family" is none of them, since what is so of it is so of the person.
const PEOPLE: [&[&str]; 34] = [
    &["mother", "mom", "mum"],
    &["father", "dad"],
    &["parent"],
    &["daughter"],
    &["son"],
    &["child", "children", "kid", "baby"],
    &["sister"],
    &["brother"],
    &["sibling"],
    &["wife"],
    &["husband"],
    &["spouse", "partner"],
    &["girlfriend"],
    &["boyfriend"],
    &["grandmother", "grandma"],
    &["grandfather", "grandpa"],
    &["grandparent"],
    &["grandchild", "grandson", "granddaughter"],
    &["aunt"],
    &["uncle"],
    &["cousin"],
    &["niece"],
    &["nephew"],
    &["friend"],
    &["roommate", "flatmate"],
    &["neighbor", "neighbour"],
    &["colleague", "coworker"],
    &["manager", "boss"],
    &["assistant", "secretary"],
    &["doctor", "physician"],
    &["dentist"],
    &["teacher"],
    &["dog", "puppy"],
    &["cat", "kitten"],
];

/// Whether `one` and `other` name the same of them, or both nobody.
pub(crate) fn of_the_same(one: &str, other: &str) -> bool {
    let (one, other) = (words(one), words(other));
    PEOPLE.iter().all(|row| {
        let names = |words: &[String]| words.iter().any(|word| row.contains(&word.as_str()));
        names(&one) == names(&other)
    })
}

/// The words of a sentence, each as it is of one: "parents" and "the parents' house" name a parent.
fn words(sentence: &str) -> Vec<String> {
    let known = |word: &str| PEOPLE.iter().any(|row| row.contains(&word));
    sentence
        .to_lowercase()
        .split(|c: char| !c.is_alphabetic())
        .map(|word| match word.strip_suffix('s') {
            Some(of_one) if known(of_one) => of_one.to_owned(),
            _ => word.to_owned(),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_so_of_one_is_not_told_of_another() {
        for (one, other) in [
            (
                "The daughter's birthday is March 14th.",
                "The son's birthday is July 9th.",
            ),
            (
                "The person's parents live in Boston.",
                "The person lives in Portland.",
            ),
            (
                "The person is allergic to nuts.",
                "The person's daughter is allergic to nuts.",
            ),
            (
                "The person's son's employer is Decathlon.",
                "The person works at Decathlon.",
            ),
        ] {
            assert!(!of_the_same(one, other), "{one} {other}");
            assert!(!of_the_same(other, one), "{other} {one}");
        }
    }

    #[test]
    fn the_same_ones_are_told_in_other_words() {
        for (one, other) in [
            (
                "The person lives in Seoul.",
                "The person has moved to Busan.",
            ),
            (
                "The person's boss is Priya.",
                "The person's new manager is Tom.",
            ),
            (
                "The person lives in Cologne.",
                "The person's family has moved to Leipzig.",
            ),
            (
                "The person's parents live in Boston.",
                "The parents' home is in Denver now.",
            ),
            (
                "The dog's name is Bruno.",
                "The person has a DOG named Bruno.",
            ),
            // Letters inside another word name nobody.
            ("The person studied in the season.", "The person catalogs."),
            ("", ""),
        ] {
            assert!(of_the_same(one, other), "{one} {other}");
        }
    }
}
