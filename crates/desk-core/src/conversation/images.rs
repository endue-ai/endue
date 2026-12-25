//! Pictures in Eris's turn (ADR 0466). A command's answer that holds a picture at its top level
//! (`image`, base64, and `mediaType`) goes back to the brain as an `ImagePart` beside the answer,
//! whose `image` then says `(sent as a picture)`: the bytes never travel as text. A brain whose
//! session does not take pictures gets the answer with one line in `image` instead. A turn holds
//! `WHOLE_PICTURES` whole screens' worth of pictures, a close-up counting for its part (ADR 0898),
//! and `MAX_PICTURE_BYTES` of them; past that the oldest give way and the brain is told which and
//! what each showed (the answer's `about`), the newest always sent.

use std::collections::VecDeque;

use desk_brain::{Brain, ContentPart, ImageMediaType, ImagePart, SENT_AS_PICTURE};
use serde_json::Value;

use crate::attachments::Attached;

/// How many whole screens' worth of pictures a turn holds, and how many pictures at most, however
/// small (ADR 0466, ADR 0898).
pub(crate) const WHOLE_PICTURES: usize = 4;
pub(crate) const MAX_PICTURES: usize = 12;
/// The pixels of a whole screen as `look` pictures one.
const WHOLE: usize = 1280 * 800;
/// The most picture bytes a turn holds, decoded (ADR 0466).
pub(crate) const MAX_PICTURE_BYTES: usize = 8 * 1024 * 1024;
/// In `image` for a brain that does not take pictures.
pub(crate) const NO_PICTURES: &str =
    "(A picture was left out: this brain does not take pictures. Say you cannot see it.)";
/// In `image` for a picture no brain may be sent: not PNG, JPEG or WebP, or past 5 MiB.
pub(crate) const BAD_PICTURE: &str =
    "(A picture was left out: it is not PNG, JPEG or WebP, or it is larger than 5 MiB.)";

/// The most characters kept of what a picture showed.
const SHOWED: usize = 200;

/// A picture a turn holds.
#[derive(Debug, Clone, PartialEq)]
struct Kept {
    bytes: usize,
    pixels: usize,
    /// What it showed, in a line, when its answer said (`about`).
    about: Option<String>,
}

impl Kept {
    fn new(part: &ImagePart, about: Option<&str>) -> Self {
        let side = |n: u32| usize::try_from(n).unwrap_or(usize::MAX);
        let pixels = part.size().map(|(w, h)| side(w).saturating_mul(side(h)));
        let line = |about: &str| about.split_whitespace().collect::<Vec<_>>().join(" ");
        Self {
            bytes: part.byte_len(),
            // One that does not say how large it is counts as a whole screen.
            pixels: pixels.unwrap_or(WHOLE).min(WHOLE),
            about: about
                .map(|about| line(about).chars().take(SHOWED).collect())
                .filter(|about: &String| !about.is_empty()),
        }
    }
}

/// The line that says which earlier pictures of the turn gave way to a newer one, and what they
/// showed.
fn gave_way(left: &[Kept]) -> String {
    let showed: Vec<&str> = left.iter().filter_map(|k| k.about.as_deref()).collect();
    let showed = match showed.is_empty() {
        true => String::new(),
        false => format!(" They showed: {}.", showed.join("; ")),
    };
    format!(
        "({} earlier picture(s) of this turn were left out: a turn holds {WHOLE_PICTURES} whole \
         screens' worth and {} MiB. Rely on the newest.{showed})",
        left.len(),
        MAX_PICTURE_BYTES / (1024 * 1024)
    )
}

/// The pictures one turn has sent, oldest first, and whether its brain takes them at all.
pub(super) struct Pictures {
    sent: VecDeque<Kept>,
    /// Whether the session takes pictures: known when it was just created, else asked once.
    takes: Option<bool>,
}

impl Pictures {
    /// The pictures of a turn whose session said `takes` when it was created (`None`: ask).
    pub(super) fn new(takes: Option<bool>) -> Self {
        Self {
            sent: VecDeque::new(),
            takes,
        }
    }

    /// Whether the session takes pictures, asked of the brain the first time it matters.
    fn takes(&mut self, brain: &dyn Brain, session: &str) -> bool {
        *self.takes.get_or_insert_with(|| {
            let shown = brain.get_session(session).ok();
            shown.and_then(|s| s.capabilities?.images) == Some(true)
        })
    }

    /// A command's answer as the brain gets it: its picture lifted into a part, or a line in its
    /// place. Anything else is unchanged and has no parts.
    pub(super) fn lift(
        &mut self,
        mut output: Value,
        brain: &dyn Brain,
        session: &str,
    ) -> (Value, Option<Vec<ContentPart>>) {
        let Some(fields) = output.as_object_mut() else {
            return (output, None);
        };
        let (Some(Value::String(data)), Some(Value::String(kind))) =
            (fields.get("image"), fields.get("mediaType"))
        else {
            return (output, None);
        };
        let part = ImageMediaType::parse(kind)
            .map(|media| ImagePart::new(media, data.clone()))
            .filter(ImagePart::fits);
        let Some(part) = part else {
            fields.insert("image".to_owned(), BAD_PICTURE.into());
            return (output, None);
        };
        if !self.takes(brain, session) {
            fields.insert("image".to_owned(), NO_PICTURES.into());
            return (output, None);
        }
        fields.insert("image".to_owned(), SENT_AS_PICTURE.into());
        let mut parts = Vec::new();
        let about = fields.get("about").and_then(Value::as_str);
        let left = self.admit(Kept::new(&part, about));
        if !left.is_empty() {
            parts.push(ContentPart::text(gave_way(&left)));
        }
        parts.push(ContentPart::Image(part));
        (output, Some(parts))
    }

    /// What the person attached to the line (ED-12, ADR 0485) as parts: words as they are, and each
    /// picture after the words that name it, counted in the turn's pictures, or a line in its place
    /// for a brain that does not take pictures.
    pub(super) fn attached(
        &mut self,
        attached: &[Attached],
        brain: &dyn Brain,
        session: &str,
    ) -> Vec<ContentPart> {
        let mut parts = Vec::new();
        for item in attached {
            match item {
                Attached::Words { text, .. } => parts.push(ContentPart::text(text.clone())),
                Attached::Picture { intro, part, .. } if self.takes(brain, session) => {
                    let left = self.admit(Kept::new(part, Some(intro)));
                    parts.push(ContentPart::text(intro.clone()));
                    if !left.is_empty() {
                        parts.push(ContentPart::text(gave_way(&left)));
                    }
                    parts.push(ContentPart::Image(part.clone()));
                }
                Attached::Picture { intro, .. } => {
                    parts.push(ContentPart::text(format!("{intro} {NO_PICTURES}")));
                }
            }
        }
        parts
    }

    /// Count `picture` in, and the oldest out until the turn is within its budget: the ones that gave
    /// way. The newest always stays.
    fn admit(&mut self, picture: Kept) -> Vec<Kept> {
        self.sent.push_back(picture);
        let mut left = Vec::new();
        while self.sent.len() > 1
            && (self.sent.len() > MAX_PICTURES
                || self.sent.iter().map(|k| k.pixels).sum::<usize>() > WHOLE * WHOLE_PICTURES
                || self.sent.iter().map(|k| k.bytes).sum::<usize>() > MAX_PICTURE_BYTES)
        {
            left.extend(self.sent.pop_front());
        }
        left
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kept(bytes: usize, pixels: usize) -> Kept {
        Kept {
            bytes,
            pixels,
            about: None,
        }
    }

    #[test]
    fn the_oldest_pictures_give_way_and_the_newest_stays() {
        let mut pictures = Pictures::new(Some(true));
        let mut admit = |bytes, pixels| pictures.admit(kept(bytes, pixels)).len();
        for _ in 0..WHOLE_PICTURES {
            assert_eq!(admit(10, WHOLE), 0);
        }
        assert_eq!(admit(10, WHOLE), 1, "a fifth screen: the first gives way");
        assert_eq!(admit(MAX_PICTURE_BYTES - 15, WHOLE), 3, "bytes count too");
        assert_eq!(admit(MAX_PICTURE_BYTES, WHOLE), 2, "one alone stays");
    }

    #[test]
    fn close_ups_count_for_their_part_and_twelve_is_the_most() {
        let mut pictures = Pictures::new(Some(true));
        let mut admit = |pixels| pictures.admit(kept(10, pixels)).len();
        for _ in 0..3 {
            assert_eq!(admit(WHOLE), 0);
        }
        for _ in 0..4 {
            assert_eq!(admit(WHOLE / 4), 0, "four quarters make a screen");
        }
        assert_eq!(admit(WHOLE / 4), 1, "the first whole one gives way");
        for _ in 0..5 {
            assert_eq!(admit(1), 0);
        }
        assert_eq!(admit(1), 1, "a thirteenth, however small");
    }

    #[test]
    fn what_gave_way_is_told_in_a_line_each() {
        let part = ImagePart::new(ImageMediaType::ImageWebp, "UklGRg==");
        let long = format!("picture 1: Safari\n\"{}\"", "가".repeat(300));
        let first = Kept::new(&part, Some(&long));
        assert_eq!(first.pixels, WHOLE, "it does not say how large it is");
        let second = Kept::new(&part, Some(" \n"));
        assert_eq!(second.about, None);
        let line = gave_way(&[first, second.clone()]);
        assert!(line.starts_with("(2 earlier picture(s)"), "{line}");
        assert!(
            line.contains("They showed: picture 1: Safari \"가"),
            "{line}"
        );
        assert!(line.chars().count() < 450, "{line}");
        assert!(!gave_way(&[second]).contains("They showed"));
    }
}
