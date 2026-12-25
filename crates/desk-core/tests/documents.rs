//! Acceptance tests of #1499 in the core: `desk.documents.text` reads only what its caller may
//! already read, asking nobody; a pdf, docx or xlsx the person attaches reaches Eris's turn as its
//! text, with its places (page, sheet, row) and how to read the rest, not as a name and a size.

mod common;
mod eris_brain;
mod support;

use std::fs;
use std::io::Write;
use std::path::Path;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_brain::ContentPart;
use desk_core::{Core, Delivery};
use eris_brain::*;
use serde_json::{Value, json};
use support::*;

const TEXT: &str = "desk.documents.text";
const READER: &str = "example.reader";
const STRANGER: &str = "example.stranger";

/// A zip at `path` holding `parts`.
fn zipped(path: &Path, parts: &[(&str, &str)]) {
    let mut zip = zip::ZipWriter::new(fs::File::create(path).unwrap());
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for (name, body) in parts {
        zip.start_file(*name, options).unwrap();
        zip.write_all(body.as_bytes()).unwrap();
    }
    zip.finish().unwrap();
}

fn docx(path: &Path) {
    let document = r#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Plan</w:t></w:r></w:p>
        <w:p><w:r><w:t>Budget is 12k</w:t></w:r></w:p></w:body></w:document>"#;
    zipped(path, &[("word/document.xml", document)]);
}

fn xlsx(path: &Path) {
    let main = r#"xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main""#;
    let workbook = format!(
        r#"<workbook {main} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets><sheet name="Budget" sheetId="1" r:id="rId1"/></sheets></workbook>"#
    );
    let rels = r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#;
    let sheet = format!(
        r#"<worksheet {main}><sheetData><row r="2"><c r="A2" t="inlineStr"><is><t>Rent</t></is></c>
        <c r="B2"><v>1200</v></c></row></sheetData></worksheet>"#
    );
    let parts = [
        ("xl/workbook.xml", workbook.as_str()),
        ("xl/_rels/workbook.xml.rels", rels),
        ("xl/worksheets/sheet1.xml", sheet.as_str()),
    ];
    zipped(path, &parts);
}

/// A one-page PDF saying `line`, with a correct cross-reference table.
fn pdf(path: &Path, line: &str) {
    let stream = format!("BT /F1 18 Tf 72 720 Td ({line}) Tj ET");
    let objects = [
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        "<< /Type /Pages /Kids [4 0 R] /Count 1 >>".to_owned(),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_owned(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] \
         /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>"
            .to_owned(),
        format!(
            "<< /Length {} >>\nstream\n{stream}\nendstream",
            stream.len()
        ),
    ];
    let mut out = b"%PDF-1.4\n".to_vec();
    let mut offsets = Vec::new();
    for (i, object) in objects.iter().enumerate() {
        offsets.push(out.len());
        out.extend_from_slice(format!("{} 0 obj\n{object}\nendobj\n", i + 1).as_bytes());
    }
    let (xref, size) = (out.len(), objects.len() + 1);
    out.extend_from_slice(format!("xref\n0 {size}\n0000000000 65535 f \n").as_bytes());
    for offset in offsets {
        out.extend_from_slice(format!("{offset:010} 00000 n \n").as_bytes());
    }
    let trailer = format!("trailer\n<< /Size {size} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n");
    out.extend_from_slice(trailer.as_bytes());
    fs::write(path, out).unwrap();
}

/// Whether this computer reads PDFs (PDFKit on macOS, pdftotext elsewhere).
fn reads_pdf(path: &Path) -> bool {
    match desk_sys::documents::whole(path) {
        Ok(_) => true,
        Err(error) => {
            eprintln!("no PDF reader here: {}", error.message);
            false
        }
    }
}

/// `caller`'s `desk.documents.text` of `args`, as its cmd.answered data.
fn read_as(core: &Core, seen: &Receiver<Delivery>, caller: &str, args: Value) -> Value {
    let scope = json!({ "permission": "cmd:invoke", "ids": [TEXT] });
    let params = json!({ "id": TEXT, "args": args, "scope": scope });
    call(core, caller, "cmd.invoke", params).unwrap();
    loop {
        let delivery = seen.recv_timeout(Duration::from_secs(10));
        let event = serde_json::to_value(delivery.expect("cmd.answered within 10 s").event);
        let event = event.unwrap();
        assert_ne!(
            event["event"], "perm.request",
            "a document read asks nobody"
        );
        if event["event"] == "cmd.answered" {
            return event["data"].clone();
        }
    }
}

#[test]
fn the_text_is_read_only_for_a_caller_that_may_read_the_file() {
    let echo = Echo::start();
    let home = home("documents-read");
    let (core, seen) = core_remembering(errands(&echo, 0), &home);
    core.start_connectors();
    docx(&home.join("Documents/plan.docx"));
    for caller in [READER, STRANGER] {
        grant(
            &core,
            caller,
            json!({ "permission": "cmd:invoke", "ids": [TEXT] }),
        );
    }
    grant(&core, READER, notes_read());

    let read = read_as(
        &core,
        &seen,
        READER,
        json!({ "path": "~/Documents/plan.docx" }),
    );
    assert_eq!(read["ok"], true, "{read}");
    let part = &read["result"];
    assert_eq!(part["kind"], "docx");
    assert_eq!(part["text"], "# Plan\nBudget is 12k\n");
    assert_eq!(
        (part["from"].as_u64(), part["more"].as_bool()),
        (Some(0), Some(false))
    );
    let later = json!({ "path": "~/Documents/plan.docx", "from": 2, "chars": 4 });
    let later = read_as(&core, &seen, READER, later);
    assert_eq!(later["result"]["text"], "Plan", "{later}");
    assert_eq!(later["result"]["more"], true);

    let refused = read_as(
        &core,
        &seen,
        STRANGER,
        json!({ "path": "~/Documents/plan.docx" }),
    );
    assert_eq!(refused["ok"], false, "{refused}");
    let why = refused["error"]["message"].as_str().unwrap_or_default();
    assert!(why.contains("may not read"), "{refused}");
}

#[test]
fn an_attached_document_reaches_the_turn_as_its_text() {
    let echo = Echo::start();
    let home = home("documents-attach");
    let errands = errands(&echo, 0);
    let (core, seen) = core_remembering(errands.clone(), &home);
    docx(&home.join("Documents/plan.docx"));
    xlsx(&home.join("Documents/budget.xlsx"));
    pdf(&home.join("Documents/memo.pdf"), "Meet at noon");
    let mut attached = vec![
        json!({ "path": "~/Documents/plan.docx" }),
        json!({ "path": "~/Documents/budget.xlsx" }),
    ];
    let pdf_read = reads_pdf(&home.join("Documents/memo.pdf"));
    if pdf_read {
        attached.push(json!({ "path": "~/Documents/memo.pdf" }));
    }
    let params = json!({ "text": "look at this", "attachments": attached,
        "scope": { "permission": "brain:converse" } });
    let turn = call(&core, "desk", "brain.say", params).unwrap()["turnId"].clone();
    let turn = turn.as_str().unwrap().to_owned();
    play(&core, &seen, &turn);

    let asked = errands.asked.lock().unwrap();
    let said: Vec<&str> = asked[0]
        .message
        .content
        .iter()
        .filter_map(ContentPart::as_text)
        .collect();
    let find = |name: &str| {
        let found = said.iter().find(|t| t.contains(name)).copied();
        found.unwrap_or_else(|| panic!("{name} not in {said:?}"))
    };
    let plan = find("~/Documents/plan.docx");
    assert!(plan.starts_with("[Attached docx file"), "{plan}");
    assert!(plan.ends_with("# Plan\nBudget is 12k\n"), "{plan}");
    let budget = find("~/Documents/budget.xlsx");
    assert!(
        budget.contains("# Budget (A2:B2)\n\tA\tB\n2\tRent\t1200\n"),
        "{budget}"
    );
    assert!(!budget.contains("desk.files.open"), "{budget}");
    if pdf_read {
        let memo = find("~/Documents/memo.pdf");
        assert!(
            memo.contains("--- page 1 ---") && memo.contains("Meet at noon"),
            "{memo}"
        );
    }
}
