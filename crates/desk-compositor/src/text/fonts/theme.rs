//! The fonts a theme brings (#910, ADR 0428). Each is among the fonts under a name of its own, and
//! which of them a text is set in is chosen here, as CSS's font matching does. So they are found
//! under the family the theme gives them, whatever the name in their file is, and ahead of a font
//! of that family the machine has.

use super::nearest;
use cosmic_text::fontdb::{Database, FaceInfo, ID, Language, Source, Style, Weight};
use cosmic_text::skrifa::raw::TableProvider as _;
use cosmic_text::skrifa::{FontRef, MetadataProvider as _, Tag};
use cosmic_text::{CacheKey, CacheKeyFlags, Command, FontSystem, SwashCache};
use std::collections::BTreeSet;
use std::ops::RangeInclusive;
use std::panic::{UnwindSafe, catch_unwind};
use std::sync::Arc;

/// The size each glyph of a theme's font is drawn in once, as it is read.
const TRIED: f32 = 16.0;
/// How far from its origin a glyph of one may reach, in ems. Its picture is made whole, however
/// large, and no memory for it would end the desk.
const FARTHEST: f32 = 32.0;

/// A font of a theme, read.
#[derive(Clone, Debug)]
pub struct ThemeFont {
    family: String,
    /// The weights it is for.
    weights: RangeInclusive<u16>,
    italic: bool,
    /// The weights it can be drawn in.
    drawn: RangeInclusive<u16>,
    face: FaceInfo,
}

impl ThemeFont {
    /// The font in a WOFF2 file, for what CSS's `@font-face` says of it: its family, the lightest
    /// and the heaviest weight it is for, and whether it is italic. Says why it cannot be used: each
    /// of its glyphs is drawn once here, which takes a moment, so this is not for a thread that draws
    /// frames.
    pub fn read(
        family: &str,
        (light, heavy): (u16, u16),
        italic: bool,
        woff2: &[u8],
    ) -> Result<ThemeFont, String> {
        let (face, drawn) = tried(|| {
            let data = wuff::decompress_woff2(woff2);
            usable(data.map_err(|e| format!("no WOFF2 font: {e:?}"))?)
        })?;
        Ok(ThemeFont {
            family: family.to_owned(),
            weights: light.min(heavy)..=light.max(heavy),
            italic,
            drawn,
            face,
        })
    }
}

/// What `read` comes to, its panic too. Nothing it made is kept then.
fn tried<T>(read: impl FnOnce() -> Result<T, String> + UnwindSafe) -> Result<T, String> {
    catch_unwind(read).unwrap_or_else(|_| Err("it is damaged: reading or drawing it panics".into()))
}

/// The face of a font and the weights it can be drawn in. Some damaged fonts are read and make the
/// crates that draw glyphs panic, which would end the thread that draws frames. So each glyph is
/// drawn here first, as a frame would draw it, in some of its weights ([`few`]). One that would make
/// a huge picture is refused before it does, and so are fonts with pictures.
fn usable(data: Vec<u8>) -> Result<(FaceInfo, RangeInclusive<u16>), String> {
    let axis = axis(&data);
    let font = FontRef::from_index(&data, 0).map_err(|e| e.to_string())?;
    let glyphs = font.maxp().map_err(|e| e.to_string())?.num_glyphs();
    let pictures = [Tag::new(b"CBDT"), Tag::new(b"sbix")];
    if pictures.iter().any(|tag| font.table_data(*tag).is_some()) {
        return Err("it has pictures".into());
    }
    let mut alone = Database::new();
    let id = alone.load_font_source(Source::Binary(Arc::new(data)));
    let id = *id.first().ok_or("it has no face")?;
    let face = alone.face(id).cloned().ok_or("it has no face")?;
    let drawn = axis.unwrap_or(face.weight.0..=face.weight.0);
    let mut system = FontSystem::new_with_locale_and_db("en-US".into(), alone);
    let mut swash = SwashCache::new();
    for weight in few(&drawn) {
        let flags = CacheKeyFlags::empty();
        for glyph in 0..glyphs {
            let key = CacheKey::new(id, glyph, TRIED, (0.0, 0.0), Weight(weight), flags).0;
            let outline = swash.get_outline_commands_uncached(&mut system, key);
            if !outline.iter().flatten().all(near) {
                return Err("a glyph is too large".into());
            }
            swash.get_image_uncached(&mut system, key);
        }
    }
    Ok((face, drawn))
}

/// Each hundred of `weights`, and both their ends.
fn few(weights: &RangeInclusive<u16>) -> BTreeSet<u16> {
    let hundreds = (1..=10).map(|n| n * 100).filter(|w| weights.contains(w));
    hundreds.chain([*weights.start(), *weights.end()]).collect()
}

/// Whether a part of a glyph drawn at [`TRIED`] is near enough to its origin.
fn near(part: &Command) -> bool {
    let points = match *part {
        Command::MoveTo(to) | Command::LineTo(to) => [to; 3],
        Command::QuadTo(by, to) => [by, to, to],
        Command::CurveTo(by, and, to) => [by, and, to],
        Command::Close => return true,
    };
    let near = |at: f32| at.abs() <= FARTHEST * TRIED;
    points.iter().all(|at| near(at.x) && near(at.y))
}

/// The weights a variable font has.
fn axis(data: &[u8]) -> Option<RangeInclusive<u16>> {
    let font = FontRef::from_index(data, 0).ok()?;
    let axis = font.axes().get_by_tag(Tag::new(b"wght"))?;
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "a cast of a float ends at the type's ends, far past any weight"
    )]
    let all = axis.min_value().ceil() as u16..=axis.max_value().floor() as u16;
    (!all.is_empty()).then_some(all)
}

/// A theme's font among the fonts.
pub(super) struct Face {
    font: ThemeFont,
    name: Arc<str>,
    pub id: ID,
}

/// Put those of `fonts` that text can be set in among `db`'s. All text is upright, so a family's
/// italic ones are left out where it has an upright one.
pub(super) fn add(db: &mut Database, fonts: &[ThemeFont]) -> Vec<Face> {
    let upright = |family: &str| {
        let mut own = fonts
            .iter()
            .filter(|f| f.family.eq_ignore_ascii_case(family));
        own.any(|f| !f.italic)
    };
    let used = fonts.iter().filter(|f| !f.italic || !upright(&f.family));
    let face = |(n, font): (usize, &ThemeFont)| {
        let name = format!("theme font {n}");
        let id = db.push_face_info(FaceInfo {
            id: ID::dummy(),
            families: vec![(name.clone(), Language::English_UnitedStates)],
            style: Style::Normal,
            ..font.face.clone()
        });
        let (font, name) = (font.clone(), Arc::from(name));
        Face { font, name, id }
    };
    used.enumerate().map(face).collect()
}

/// The family of `faces` that CSS calls `name`, as the theme gives it.
pub(super) fn family<'a>(faces: &'a [Face], name: &str) -> Option<&'a str> {
    let mut own = faces.iter().map(|face| face.font.family.as_str());
    own.find(|family| family.eq_ignore_ascii_case(name))
}

/// What a text of weight `want` in `family` is set in: the name of one of `faces`, and the weight
/// it is drawn in. Of two for the same weight it is the last, as in CSS.
pub(super) fn pick(faces: &[Face], family: &str, want: u16) -> Option<(Arc<str>, u16)> {
    let own = || {
        faces
            .iter()
            .filter(|f| f.font.family.eq_ignore_ascii_case(family))
    };
    let of = |weight: u16| own().rfind(|f| f.font.weights.contains(&weight));
    let face = of(want).or_else(|| {
        let ends = own().flat_map(|f| [*f.font.weights.start(), *f.font.weights.end()]);
        of(nearest(&ends.collect::<Vec<u16>>(), want))
    })?;
    let drawn = &face.font.drawn;
    // Where it is for a weight but not drawn in it, the nearest one it is drawn in.
    let weight = want.clamp(*face.font.weights.start(), *face.font.weights.end());
    Some((
        Arc::clone(&face.name),
        weight.clamp(*drawn.start(), *drawn.end()),
    ))
}

#[cfg(test)]
#[path = "theme_tests.rs"]
mod tests;
