//! Pictures in a turn (ADR 0466): the parts beside text, the limits the contract sets, and the
//! base64 the bytes travel in. Clients and the desk share these so every brain is held to the same
//! numbers.

use std::ops::Deref;

use crate::{ContentPart, ImageMediaType, ImagePart, ImagePartType, TextPart, TextPartType};

/// The most bytes one picture holds, decoded (the contract's 6990508 base64 characters).
pub const MAX_IMAGE_BYTES: usize = 5 * 1024 * 1024;

/// What a command's answer keeps in `image` once its picture went to the brain as a part.
pub const SENT_AS_PICTURE: &str = "(sent as a picture)";

impl ContentPart {
    /// A text part.
    pub fn text(text: impl Into<String>) -> Self {
        Self::Text(TextPart {
            r#type: TextPartType::Text,
            text: text.into(),
        })
    }

    /// The words of a text part; `None` for a picture.
    pub fn as_text(&self) -> Option<&str> {
        match self {
            Self::Text(part) => Some(&part.text),
            Self::Image(_) => None,
        }
    }

    /// The picture of an image part; `None` for words.
    pub fn as_image(&self) -> Option<&ImagePart> {
        match self {
            Self::Image(part) => Some(part),
            Self::Text(_) => None,
        }
    }
}

/// What a picture reads as where words are read.
static NO_WORDS: TextPart = TextPart {
    r#type: TextPartType::Text,
    text: String::new(),
};

/// A part reads as its text part, so code that reads a message's words (`part.text`) reads them as
/// it did before pictures; a picture reads as no words.
impl Deref for ContentPart {
    type Target = TextPart;

    fn deref(&self) -> &TextPart {
        match self {
            Self::Text(part) => part,
            Self::Image(_) => &NO_WORDS,
        }
    }
}

impl ImageMediaType {
    /// The media type a command named, when it is one a brain may be sent.
    pub fn parse(name: &str) -> Option<Self> {
        match name.trim().to_ascii_lowercase().as_str() {
            "image/png" => Some(Self::ImagePng),
            "image/jpeg" | "image/jpg" => Some(Self::ImageJpeg),
            "image/webp" => Some(Self::ImageWebp),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::ImagePng => "image/png",
            Self::ImageJpeg => "image/jpeg",
            Self::ImageWebp => "image/webp",
        }
    }

    /// The file name extension a picture of this type is written with.
    pub fn extension(self) -> &'static str {
        match self {
            Self::ImagePng => "png",
            Self::ImageJpeg => "jpg",
            Self::ImageWebp => "webp",
        }
    }

    /// The type the bytes say they are, by their first bytes.
    pub fn sniff(bytes: &[u8]) -> Option<Self> {
        if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            Some(Self::ImagePng)
        } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
            Some(Self::ImageJpeg)
        } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
            Some(Self::ImageWebp)
        } else {
            None
        }
    }
}

impl ImagePart {
    /// A picture of `media_type` whose bytes are the base64 `data`.
    pub fn new(media_type: ImageMediaType, data: impl Into<String>) -> Self {
        Self {
            r#type: ImagePartType::Image,
            media_type,
            data: data.into(),
        }
    }

    /// How many bytes the picture holds, from the length of its base64 alone.
    pub fn byte_len(&self) -> usize {
        decoded_len(&self.data)
    }

    /// Its width and height in pixels, for a PNG, whose first bytes say so.
    pub fn size(&self) -> Option<(u32, u32)> {
        // 24 bytes: the signature, the first chunk's length and name, the width and the height.
        let head = decode(self.data.get(..32)?)?;
        if ImageMediaType::sniff(&head) != Some(ImageMediaType::ImagePng) {
            return None;
        }
        let side = |at: usize| Some(u32::from_be_bytes(head.get(at..at + 4)?.try_into().ok()?));
        Some((side(16)?, side(20)?))
    }

    /// Whether the contract allows it: base64 that decodes, and at most `MAX_IMAGE_BYTES`.
    pub fn fits(&self) -> bool {
        self.byte_len() <= MAX_IMAGE_BYTES && self.byte_len() > 0 && decode(&self.data).is_some()
    }
}

/// How many bytes standard base64 `data` decodes to, padding counted out.
pub fn decoded_len(data: &str) -> usize {
    let data = data.trim_end_matches('=');
    data.len() * 3 / 4
}

/// Standard base64 (with or without padding) decoded; `None` when it is not base64.
pub fn decode(data: &str) -> Option<Vec<u8>> {
    let data = data.trim_end_matches('=').as_bytes();
    if data.len() % 4 == 1 {
        return None;
    }
    let mut out = Vec::with_capacity(data.len() * 3 / 4);
    let (mut bits, mut held) = (0u32, 0u32);
    for &byte in data {
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        bits = (bits << 6) | u32::from(value);
        held += 6;
        if held >= 8 {
            held -= 8;
            out.push((bits >> held).to_le_bytes()[0]);
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

    #[test]
    fn a_png_says_how_large_it_is() {
        let of = |data: &str| ImagePart::new(ImageMediaType::ImagePng, data).size();
        assert_eq!(of(PNG), Some((1, 1)));
        assert_eq!(of("iVBORw0KGgo="), None, "only its first bytes");
        assert_eq!(of(&"_".repeat(40)), None, "not base64");
        assert_eq!(of(&"A".repeat(40)), None, "not a PNG");
    }

    #[test]
    fn base64_decodes_and_counts_its_bytes() {
        let bytes = decode(PNG).unwrap();
        assert_eq!(bytes.len(), decoded_len(PNG));
        assert_eq!(
            ImageMediaType::sniff(&bytes),
            Some(ImageMediaType::ImagePng)
        );
        assert_eq!(decode("aGk="), Some(b"hi".to_vec()));
        assert_eq!(decode("aGk"), Some(b"hi".to_vec()));
        assert_eq!(decode("a!=="), None);
    }

    #[test]
    fn only_three_media_types_are_pictures() {
        assert_eq!(
            ImageMediaType::parse("image/JPEG"),
            Some(ImageMediaType::ImageJpeg)
        );
        assert_eq!(ImageMediaType::parse("image/gif"), None);
        let part = ImagePart::new(ImageMediaType::ImagePng, PNG);
        assert!(part.fits());
        assert!(!ImagePart::new(ImageMediaType::ImagePng, "%%%%").fits());
    }
}
