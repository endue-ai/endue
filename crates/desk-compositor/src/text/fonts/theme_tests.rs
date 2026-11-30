use super::*;
use crate::text::fonts::Fonts;
use crate::text::style::FontStack;
use cosmic_text::fontdb::{Stretch, Weight};

/// A font of `family` for `weights`, which is drawn in `drawn`.
fn font(
    family: &str,
    weights: RangeInclusive<u16>,
    drawn: RangeInclusive<u16>,
    italic: bool,
) -> ThemeFont {
    let face = FaceInfo {
        id: ID::dummy(),
        source: Source::Binary(Arc::new(Vec::new())),
        index: 0,
        families: vec![(
            "As its file says".to_owned(),
            Language::English_UnitedStates,
        )],
        post_script_name: String::new(),
        style: if italic { Style::Italic } else { Style::Normal },
        weight: Weight(*drawn.start()),
        stretch: Stretch::Normal,
        monospaced: false,
    };
    ThemeFont {
        family: family.to_owned(),
        weights,
        italic,
        drawn,
        face,
    }
}

/// Which of `faces` a text of each weight in "Serif" is set in, and the weight it is drawn in.
fn picked(faces: &[Face], wants: &[u16]) -> Vec<(usize, u16)> {
    let one = |want: &u16| {
        let (name, weight) = pick(faces, "sERIF", *want).expect("a face");
        let n = faces.iter().position(|face| face.name == name);
        (n.expect("one of them"), weight)
    };
    wants.iter().map(one).collect()
}

#[test]
fn a_weight_takes_the_font_css_would() {
    let mut db = Database::new();
    let two = [
        font("Other", 100..=900, 100..=900, false),
        font("Serif", 400..=400, 400..=400, false),
        font("Serif", 700..=700, 700..=700, false),
    ];
    let two = add(&mut db, &two);
    let got = picked(&two, &[300, 400, 500, 501, 600, 900]);
    let want = [(1, 400), (1, 400), (1, 400), (2, 700), (2, 700), (2, 700)];
    assert_eq!(got, want);
    assert_eq!(pick(&two, "Sans", 400), None);

    // Ranges with a gap between them, and a font that is drawn in fewer weights than it is for.
    let ranges = [
        font("Serif", 100..=300, 100..=300, false),
        font("Serif", 600..=900, 600..=700, false),
    ];
    let ranges = add(&mut db, &ranges);
    let got = picked(&ranges, &[100, 250, 400, 500, 550, 650, 800]);
    let want = [
        (0, 100),
        (0, 250),
        (0, 300),
        (0, 300),
        (1, 600),
        (1, 650),
        (1, 700),
    ];
    assert_eq!(got, want);

    // For the same weight, the last one. One that is drawn in one weight is drawn in that.
    let same = [
        font("Serif", 100..=900, 100..=900, false),
        font("Serif", 500..=600, 450..=450, false),
    ];
    let same = add(&mut db, &same);
    let got = picked(&same, &[499, 500, 600, 601]);
    assert_eq!(got, [(0, 499), (1, 450), (1, 450), (0, 601)]);

    // The heaviest weight of a range is near as well. A text is in no weight its font is not for,
    // even if it could be drawn in it.
    let nested = [
        font("Serif", 100..=380, 100..=900, false),
        font("Serif", 200..=300, 200..=300, false),
    ];
    let nested = add(&mut db, &nested);
    assert_eq!(picked(&nested, &[390]), [(0, 380)]);
}

#[test]
fn a_family_the_machine_has_too_is_the_themes() {
    let inter = include_bytes!("../../../tests/fonts/inter.ttf");
    let woff2 = include_bytes!("../../../../../apps/theme-amber/fonts/ibm-plex-mono.woff2");
    let brought = ThemeFont::read("inter", (100, 700), false, woff2).unwrap();
    let mut machine = Fonts::from_data([inter.to_vec()]);
    let mut themed = machine.themed(&[brought]);
    let mut after = themed.themed(&[]);
    let stack = FontStack::new("Inter, sans-serif");
    let family = |fonts: &mut Fonts| fonts.face(&stack, 400).0.to_string();
    assert_eq!(family(&mut machine), "Inter");
    assert_eq!(family(&mut themed), "theme font 0");
    assert_eq!(family(&mut after), "Inter");
}

#[test]
fn a_familys_italic_is_used_only_where_it_has_nothing_else() {
    let mut db = Database::new();
    let fonts = [
        font("Serif", 400..=400, 400..=400, true),
        font("serif", 400..=400, 400..=400, false),
        font("Hand", 400..=400, 400..=400, true),
    ];
    let faces = add(&mut db, &fonts);
    let used: Vec<_> = faces
        .iter()
        .map(|f| (f.font.family.as_str(), f.font.italic))
        .collect();
    assert_eq!(used, [("serif", false), ("Hand", true)]);
    assert_eq!(
        (family(&faces, "HAND"), family(&faces, "none")),
        (Some("Hand"), None)
    );
    // Each is upright, under a name that nothing else has.
    let in_db: Vec<_> = db
        .faces()
        .map(|f| (f.style, f.families[0].0.as_str()))
        .collect();
    let names = faces.iter().map(|face| (Style::Normal, &*face.name));
    assert_eq!(in_db, names.collect::<Vec<_>>());
    assert_ne!(in_db[0], in_db[1]);
}

#[test]
fn what_is_no_font_is_refused() {
    let read = |woff2: &[u8]| ThemeFont::read("Serif", (400, 400), false, woff2);
    for bad in [
        b"".as_slice(),
        b"wOF2",
        b"wOF2 but no font after it at all, only words",
    ] {
        assert!(read(bad).is_err(), "{bad:?}");
    }
    // A font that is not packed is no WOFF2 either.
    let plain = include_bytes!("../../../tests/fonts/inter.ttf");
    assert!(read(plain).is_err());
}

/// Amber's font, decoded.
fn decoded() -> Vec<u8> {
    let woff2 = include_bytes!("../../../../../apps/theme-amber/fonts/ibm-plex-mono.woff2");
    wuff::decompress_woff2(woff2).expect("a font")
}

/// Where `tag`'s table starts in a font.
fn table(font: &[u8], tag: &[u8; 4]) -> usize {
    let entry = font[12..].chunks(16).find(|entry| entry.starts_with(tag));
    let at = &entry.expect("the table")[8..12];
    u32::from_be_bytes(at.try_into().unwrap()) as usize
}

#[test]
fn a_font_that_cannot_be_drawn_is_refused() {
    let read = |font: Vec<u8>| tried(|| usable(font)).map(|(_, drawn)| drawn);
    assert_eq!(read(decoded()), Ok(100..=700));
    let woff2 = include_bytes!("../../../../../apps/theme-amber/fonts/ibm-plex-mono.woff2");
    let backwards = ThemeFont::read("Mono", (800, 200), true, woff2).unwrap();
    assert_eq!((backwards.weights, backwards.italic), (200..=800, true));
    // Its heaviest weight is lighter than its lightest.
    let mut weights = decoded();
    let axis = table(&weights, b"fvar") + 16;
    assert_eq!(&weights[axis..axis + 4], b"wght");
    weights[axis + 12..axis + 16].fill(0);
    assert!(read(weights).is_err_and(|why| why.contains("damaged")));
    // Its first glyph has no contours and no instructions, and a flag for a point all the same.
    let mut glyph = decoded();
    let first = table(&glyph, b"glyf");
    glyph[first..first + 2].fill(0);
    glyph[first + 10..first + 13].copy_from_slice(&[0, 0, 1]);
    assert!(read(glyph.clone()).is_err_and(|why| why.contains("damaged")));
    // So too where its one weight is no hundred.
    for value in [4, 8, 12] {
        glyph[axis + value..axis + value + 4].copy_from_slice(&(450u32 << 16).to_be_bytes());
    }
    assert!(read(glyph).is_err_and(|why| why.contains("damaged")));
    // A unit is a sixteenth of an em, so its glyphs are about fifty ems high.
    let mut large = decoded();
    let units = table(&large, b"head") + 18;
    large[units..units + 2].copy_from_slice(&16u16.to_be_bytes());
    assert!(read(large).is_err_and(|why| why.contains("too large")));
    // At 35 units an em, only its heavier weights reach too far. Without them it can be used.
    let mut heavy = decoded();
    heavy[units..units + 2].copy_from_slice(&35u16.to_be_bytes());
    assert!(read(heavy.clone()).is_err_and(|why| why.contains("too large")));
    heavy[axis + 12..axis + 16].copy_from_slice(&(400u32 << 16).to_be_bytes());
    assert_eq!(read(heavy), Ok(100..=400));
    // Its first table is one of pictures.
    for tag in [b"CBDT", b"sbix"] {
        let mut pictures = decoded();
        pictures[12..16].copy_from_slice(tag);
        assert!(read(pictures).is_err_and(|why| why.contains("pictures")));
    }
}

#[test]
fn a_glyph_is_tried_in_each_hundred_and_at_both_ends() {
    let tried = |weights| few(&weights).into_iter().collect::<Vec<u16>>();
    assert_eq!(tried(250..=450), [250, 300, 400, 450]);
    assert_eq!(tried(100..=300), [100, 200, 300]);
    assert_eq!(tried(450..=450), [450]);
    assert_eq!(tried(950..=1000), [950, 1000]);
}

#[test]
fn no_point_of_a_glyph_is_too_far_away() {
    let far = FARTHEST * TRIED;
    let reaches = |points: [[f32; 2]; 3]| {
        let [by, and, to] = points.map(Into::into);
        [
            Command::MoveTo(to),
            Command::LineTo(to),
            Command::QuadTo(and, to),
            Command::CurveTo(by, and, to),
        ]
        .map(|part| near(&part))
    };
    assert!(near(&Command::Close));
    let most = [far, -far];
    assert_eq!(reaches([most; 3]), [true; 4]);
    let none = f32::NAN;
    for past in [far + 1.0, -far - 1.0, f32::INFINITY, none] {
        for bad in [[past, 0.0], [0.0, past]] {
            assert_eq!(reaches([most, most, bad]), [false; 4], "{bad:?}");
            assert_eq!(reaches([most, bad, most]), [true, true, false, false]);
            assert_eq!(reaches([bad, most, most]), [true, true, true, false]);
        }
    }
}
