//! Pictures in Eris's turn (ADR 0466). A command's answer that holds a picture at its top level
//! (`image`, base64, and `mediaType`) goes back to the brain as an `ImagePart` beside the answer,
//! whose `image` then says `(sent as a picture)`: the bytes never travel as text. A brain whose
//! session does not take pictures gets the answer with one line in `image` instead. A turn sends at
//! most `MAX_PICTURES` pictures and `MAX_PICTURE_BYTES` of them; past that the oldest give way and
//! the brain is told so, the newest always sent.

use std::collections::VecDeque;

use desk_brain::{Brain, ContentPart, ImageMediaType, ImagePart, SENT_AS_PICTURE};
use serde_json::Value;

use crate::attachments::Attached;

/// The most pictures a turn holds (ADR 0466).
pub(crate) const MAX_PICTURES: usize = 4;
/// The most picture bytes a turn holds, decoded (ADR 0466).
pub(crate) const MAX_PICTURE_BYTES: usize = 8 * 1024 * 1024;
/// In `image` for a brain that does not take pictures.
pub(crate) const NO_PICTURES: &str =
    "(A picture was left out: this brain does not take pictures. Say you cannot see it.)";
/// In `image` for a picture no brain may be sent: not PNG, JPEG or WebP, or past 5 MiB.
pub(crate) const BAD_PICTURE: &str =
    "(A picture was left out: it is not PNG, JPEG or WebP, or it is larger than 5 MiB.)";

/// The line that says how many earlier pictures of the turn gave way to a newer one.
pub(crate) fn gave_way(count: usize) -> String {
    format!(
        "({count} earlier picture(s) of this turn were left out: a turn holds at most \
         {MAX_PICTURES} pictures and {} MiB. Rely on the newest.)",
        MAX_PICTURE_BYTES / (1024 * 1024)
    )
}

/// The pictures one turn has sent, oldest first, and whether its brain takes them at all.
pub(super) struct Pictures {
    /// Each picture's bytes, oldest first.
    sent: VecDeque<usize>,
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
        let left = self.admit(part.byte_len());
        if left > 0 {
            parts.push(ContentPart::text(gave_way(left)));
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
                    let left = self.admit(part.byte_len());
                    parts.push(ContentPart::text(intro.clone()));
                    if left > 0 {
                        parts.push(ContentPart::text(gave_way(left)));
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

    /// Count a new picture of `bytes` in, and the oldest out until the turn is within its budget:
    /// how many gave way. The newest always stays.
    fn admit(&mut self, bytes: usize) -> usize {
        self.sent.push_back(bytes);
        let mut left = 0;
        while self.sent.len() > 1
            && (self.sent.len() > MAX_PICTURES
                || self.sent.iter().sum::<usize>() > MAX_PICTURE_BYTES)
        {
            self.sent.pop_front();
            left += 1;
        }
        left
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_oldest_pictures_give_way_and_the_newest_stays() {
        let mut pictures = Pictures::new(Some(true));
        assert_eq!(
            (0..MAX_PICTURES).map(|_| pictures.admit(10)).sum::<usize>(),
            0
        );
        assert_eq!(
            pictures.admit(10),
            1,
            "a fifth picture: the first gives way"
        );
        assert_eq!(pictures.admit(MAX_PICTURE_BYTES - 15), 3, "bytes count too");
        assert_eq!(
            pictures.admit(MAX_PICTURE_BYTES),
            2,
            "one picture alone stays"
        );
    }
}
