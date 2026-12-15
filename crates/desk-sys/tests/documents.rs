//! Acceptance tests of #1499: the text of docx, xlsx and pdf files, built here, with the places a
//! reader cites. A docx's heading, list and table; an xlsx's shared strings, numbers, formula,
//! boolean and dates, each row by its number under its column letters; a pdf's two pages where
//! pdftotext (or PDFKit, on macOS) reads them. Parts by `from` and `chars`, and the limits.

use std::io::Write;
use std::path::{Path, PathBuf};

use desk_sys::ErrorCode;
use desk_sys::documents::{Kind, MAX_BYTES, text, whole};

fn temp(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("desk-sys-documents-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

/// A zip at `path` holding `parts`.
fn zipped(path: &Path, parts: &[(&str, &str)]) {
    let file = std::fs::File::create(path).unwrap();
    let mut zip = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for (name, body) in parts {
        zip.start_file(*name, options).unwrap();
        zip.write_all(body.as_bytes()).unwrap();
    }
    zip.finish().unwrap();
}

const W: &str = r#"xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main""#;

fn docx(path: &Path) {
    let run = |t: &str| format!(r#"<w:r><w:t xml:space="preserve">{t}</w:t></w:r>"#);
    let cell = |t: &str| format!("<w:tc><w:p>{}</w:p></w:tc>", run(t));
    let body = [
        format!(r#"<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>{}</w:p>"#, run("Plan")),
        format!("<w:p>{}{}</w:p>", run("Budget is "), run("12k")),
        "<w:p/><w:p/>".to_owned(),
        format!(
            r#"<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>{}</w:p>"#,
            run("Ship")
        ),
        format!(
            "<w:tbl><w:tr>{}{}</w:tr><w:tr>{}{}</w:tr></w:tbl>",
            cell("Name"),
            cell("Amount"),
            cell("Rent"),
            cell("1200")
        ),
        format!(
            r#"<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr>{}</w:p>"#,
            run("다음 단계")
        ),
        format!(
            "<w:p>{}<w:del><w:r><w:delText>gone</w:delText></w:r></w:del></w:p>",
            run("한글 끝")
        ),
    ]
    .concat();
    let document = format!("<w:document {W}><w:body>{body}</w:body></w:document>");
    zipped(path, &[("word/document.xml", &document)]);
}

const MAIN: &str = r#"xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main""#;

fn xlsx(path: &Path) {
    let workbook = format!(
        r#"<workbook {MAIN} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets><sheet name="Budget" sheetId="1" r:id="rId1"/><sheet name="Empty" sheetId="2" r:id="rId2"/></sheets></workbook>"#
    );
    let rels = r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>
        <Relationship Id="rId2" Type="worksheet" Target="/xl/worksheets/sheet2.xml"/></Relationships>"#;
    let shared = format!(
        r#"<sst {MAIN}><si><t>Item</t></si><si><t>Amount</t></si><si><t>Due</t></si>
        <si><r><t>Re</t></r><r><t>nt</t></r><rPh><t>れんと</t></rPh></si></sst>"#
    );
    let styles = format!(
        r#"<styleSheet {MAIN}><numFmts><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm"/></numFmts>
        <cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="4"/></cellXfs></styleSheet>"#
    );
    let sheet1 = format!(
        r#"<worksheet {MAIN}><sheetData>
        <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>
        <row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" s="3"><v>1200.5</v></c><c r="C2" s="1"><v>45658</v></c></row>
        <row r="3"><c r="A3"/></row>
        <row r="4"><c r="A4" t="inlineStr"><is><t>Total</t></is></c><c r="B4"><f>SUM(B2:B3)</f><v>1200.5</v></c>
          <c r="C4" t="b"><v>1</v></c><c r="D4" t="str"><f>"o"&amp;"k"</f><v>ok</v></c>
          <c r="E4" s="2"><v>45658.75</v></c></row>
        </sheetData></worksheet>"#
    );
    let sheet2 = format!(r#"<worksheet {MAIN}><sheetData/></worksheet>"#);
    zipped(
        path,
        &[
            ("xl/workbook.xml", &workbook),
            ("xl/_rels/workbook.xml.rels", rels),
            ("xl/sharedStrings.xml", &shared),
            ("xl/styles.xml", &styles),
            ("xl/worksheets/sheet1.xml", &sheet1),
            ("xl/worksheets/sheet2.xml", &sheet2),
        ],
    );
}

#[test]
fn a_docx_reads_as_headings_lists_and_tables() {
    let dir = temp("docx");
    let path = dir.join("Plan.DOCX");
    docx(&path);
    assert_eq!(Kind::of(&path), Some(Kind::Docx));
    let (kind, text) = whole(&path).unwrap();
    assert_eq!(kind, Kind::Docx);
    assert_eq!(
        text,
        "# Plan\nBudget is 12k\n\n- Ship\n| Name | Amount |\n| Rent | 1200 |\n## 다음 단계\n한글 끝\n"
    );
}

#[test]
fn an_xlsx_reads_as_rows_under_their_column_letters() {
    let dir = temp("xlsx");
    let path = dir.join("budget.xlsx");
    xlsx(&path);
    let (kind, text) = whole(&path).unwrap();
    assert_eq!(kind, Kind::Xlsx);
    assert_eq!(
        text,
        "# Budget (A1:E4)\n\tA\tB\tC\tD\tE\n\
         1\tItem\tAmount\tDue\t\t\n\
         2\tRent\t1200.5\t2025-01-01\t\t\n\
         4\tTotal\t1200.5\tTRUE\tok\t2025-01-01T18:00:00\n\n\
         # Empty (empty)\n\n"
    );
}

#[test]
fn a_part_is_cut_by_characters_and_says_what_follows() {
    let dir = temp("parts");
    let path = dir.join("plan.docx");
    docx(&path);
    let all = text(&path, 0, 0).unwrap();
    assert_eq!(all.from, 0);
    assert!(!all.more);
    assert_eq!(all.total, all.text.chars().count());
    let part = text(&path, 2, 4).unwrap();
    assert_eq!(part.text, "Plan");
    assert!(part.more);
    assert_eq!(part.total, all.total);
    // Counted in characters, not bytes: the Korean at the end is whole.
    let end = text(&path, all.total - 5, 100).unwrap();
    assert_eq!(end.text, "한글 끝\n");
    assert!(!end.more);
    let past = text(&path, all.total + 10, 5).unwrap();
    assert_eq!(past.text, "");
    assert_eq!(past.from, all.total);
}

#[test]
fn what_is_not_a_readable_document_is_refused_in_words() {
    let dir = temp("refused");
    let notes = dir.join("notes.txt");
    std::fs::write(&notes, "hello").unwrap();
    assert_eq!(whole(&notes).unwrap_err().code, ErrorCode::InvalidParams);
    let broken = dir.join("broken.docx");
    std::fs::write(&broken, "not a zip").unwrap();
    let error = whole(&broken).unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidParams);
    assert!(
        error.message.contains("not a readable"),
        "{}",
        error.message
    );
    let no_body = dir.join("empty.xlsx");
    zipped(&no_body, &[("hello.txt", "hi")]);
    assert_eq!(whole(&no_body).unwrap_err().code, ErrorCode::InvalidParams);
    assert_eq!(
        whole(&dir.join("gone.pdf")).unwrap_err().code,
        ErrorCode::NotFound
    );
    let huge = dir.join("huge.pdf");
    std::fs::File::create(&huge)
        .unwrap()
        .set_len(MAX_BYTES + 1)
        .unwrap();
    let error = whole(&huge).unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidParams);
    assert!(error.message.contains("more than"), "{}", error.message);
}

/// A PDF of `pages`, each one line of Helvetica, with a correct cross-reference table.
fn pdf(pages: &[&str]) -> Vec<u8> {
    let n = pages.len();
    let mut objects = vec![
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        format!(
            "<< /Type /Pages /Kids [{}] /Count {n} >>",
            (0..n)
                .map(|i| format!("{} 0 R", 4 + 2 * i))
                .collect::<Vec<_>>()
                .join(" ")
        ),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_owned(),
    ];
    for (i, line) in pages.iter().enumerate() {
        let stream = format!("BT /F1 18 Tf 72 720 Td ({line}) Tj ET");
        objects.push(format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {} 0 R >>",
            5 + 2 * i
        ));
        objects.push(format!(
            "<< /Length {} >>\nstream\n{stream}\nendstream",
            stream.len()
        ));
    }
    let mut out = b"%PDF-1.4\n".to_vec();
    let mut offsets = Vec::new();
    for (i, object) in objects.iter().enumerate() {
        offsets.push(out.len());
        out.extend_from_slice(format!("{} 0 obj\n{object}\nendobj\n", i + 1).as_bytes());
    }
    let xref = out.len();
    out.extend_from_slice(
        format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1).as_bytes(),
    );
    for offset in offsets {
        out.extend_from_slice(format!("{offset:010} 00000 n \n").as_bytes());
    }
    out.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n",
            objects.len() + 1
        )
        .as_bytes(),
    );
    out
}

#[test]
fn a_pdf_reads_page_by_page_where_a_reader_is_installed() {
    let dir = temp("pdf");
    let path = dir.join("two.pdf");
    std::fs::write(&path, pdf(&["Hello page one", "Second page here"])).unwrap();
    let read = whole(&path);
    if let Err(error) = &read
        && error.code == ErrorCode::Unsupported
    {
        assert!(error.message.contains("pdftotext"), "{}", error.message);
        eprintln!("no PDF reader here: {}", error.message);
        return;
    }
    let (kind, text) = read.unwrap();
    assert_eq!(kind, Kind::Pdf);
    let one = text.find("--- page 1 ---").expect(&text);
    let two = text.find("--- page 2 ---").expect(&text);
    assert!(one < two, "{text}");
    assert!(text[one..two].contains("Hello page one"), "{text}");
    assert!(text[two..].contains("Second page here"), "{text}");
    std::fs::write(&path, b"%PDF-1.4 broken").unwrap();
    assert!(whole(&path).is_err());
}
