use desk_platform::wire_documents::{
    DocumentEdit, DocumentQuery, DocumentSettings, DocumentStatus, NewDocument, Visibility,
};
use desk_platform::{ErrorKind, Platform, Tokens};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::Arc;
use std::thread;

struct Account;
impl Tokens for Account {
    fn token(&self) -> Option<String> {
        Some("test-account".into())
    }
    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}

// One real HTTP request per call. A mismatched method, route, account or request body fails the test.
fn exchange<T>(
    verb: &str,
    path: &str,
    request: Value,
    status: u16,
    response: Value,
    call: impl FnOnce(&Platform) -> T,
) -> T {
    let socket = TcpListener::bind("127.0.0.1:0").unwrap();
    let platform = Platform::new(
        &format!("http://{}", socket.local_addr().unwrap()),
        Arc::new(Account),
    )
    .unwrap();
    thread::scope(|scope| {
        let server=scope.spawn(move||{
            let (mut stream,_) = socket.accept().unwrap();
            let mut r=BufReader::new(&stream);
            let mut line=String::new();r.read_line(&mut line).unwrap();
            assert_eq!(line.trim(),format!("{verb} {path} HTTP/1.1"));
            let mut size=0;let mut auth=false;
            loop {
                line.clear();r.read_line(&mut line).unwrap();
                if line=="\r\n"{break}
                let (k,v)=line.trim().split_once(':').unwrap();
                if k.eq_ignore_ascii_case("content-length"){size=v.trim().parse().unwrap();}
                if k.eq_ignore_ascii_case("authorization"){auth=v.trim()=="Bearer test-account";}
            }
            assert!(auth);
            let mut data=vec![0;size];r.read_exact(&mut data).unwrap();
            let body=if size==0{Value::Null}else{serde_json::from_slice(&data).unwrap()};
            assert_eq!(body,request);
            let reply=if status==204{String::new()}else{response.to_string()};
            write!(stream,"HTTP/1.1 {status} Test\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",reply.len()).unwrap();
        });
        let value = call(&platform);
        server.join().unwrap();
        value
    })
}

fn document() -> Value {
    json!({"id":"doc_1","space_id":"sp_1","title":"Notes","body":"One","status":"active","revision":2,"visibility":"public","post_policy":"members","updated_at":"2026-11-30T00:00:00Z","can_edit":true,"can_manage":true})
}
#[test]
fn searches_pages_and_preserves_account_permissions_and_conflicts() {
    let root = "/api/v1/spaces/sp_1/documents";
    let query = DocumentQuery {
        q: Some("A & B".into()),
        status: Some(DocumentStatus::Archived),
        limit: Some(50),
        offset: Some(50),
    };
    let page = exchange(
        "GET",
        &format!("{root}?q=A%20%26%20B&status=archived&limit=50&offset=50"),
        Value::Null,
        200,
        json!({"data":{"items":[],"can_create":false,"can_manage":false,"total":60}}),
        |p| p.documents("sp_1", &query),
    )
    .unwrap();
    assert_eq!(page.total, 60);
    assert!(!page.can_create);
    let edit = DocumentEdit {
        base_revision: 2,
        body: Some("unsaved".into()),
        ..Default::default()
    };
    let error = exchange(
        "PATCH",
        &format!("{root}/doc_1"),
        json!({"base_revision":2,"body":"unsaved"}),
        409,
        json!({"error":{"code":"DOCUMENT_REVISION_CONFLICT","message":"Revision changed"}}),
        |p| p.edit_document("sp_1", "doc_1", &edit),
    )
    .unwrap_err();
    assert_eq!(error.kind, ErrorKind::Conflict);
    let error = exchange(
        "GET",
        &format!("{root}/doc%2Fother"),
        Value::Null,
        403,
        json!({"error":{"message":"No access"}}),
        |p| p.document("sp_1", "doc/other"),
    )
    .unwrap_err();
    assert_eq!(error.kind, ErrorKind::Forbidden);
}
#[test]
fn exercises_the_document_lifecycle_settings_and_history() {
    let root = "/api/v1/spaces/sp_1/documents";
    let one = format!("{root}/doc_1");
    let doc = json!({"data":document()});
    let new = NewDocument {
        title: "Notes".into(),
        body: Some("One".into()),
        ..Default::default()
    };
    let made = exchange(
        "POST",
        root,
        json!({"title":"Notes","body":"One"}),
        201,
        doc.clone(),
        |p| p.create_document("sp_1", &new),
    )
    .unwrap();
    assert_eq!(made.row.revision, 2);
    assert!(
        exchange("GET", &one, Value::Null, 200, doc.clone(), |p| p
            .document("sp_1", "doc_1"))
        .unwrap()
        .can_manage
    );
    let settings = DocumentSettings {
        visibility: Some(Visibility::Private),
        people: Some(vec!["u_test".into()]),
        ..Default::default()
    };
    exchange(
        "PATCH",
        &format!("{one}/settings"),
        json!({"visibility":"private","people":["u_test"]}),
        200,
        doc.clone(),
        |p| p.document_settings("sp_1", "doc_1", &settings),
    )
    .unwrap();
    let revision = json!({"revision":1,"title":"Earlier","created_at":"2026-11-01T00:00:00Z"});
    let history = exchange(
        "GET",
        &format!("{one}/revisions"),
        Value::Null,
        200,
        json!({"data":{"current_revision":2,"items":[revision.clone()]}}),
        |p| p.document_history("sp_1", "doc_1"),
    )
    .unwrap();
    assert_eq!(history.items.len(), 1);
    let mut full = revision;
    full["body"] = json!("Earlier text");
    full["document_id"] = json!("doc_1");
    let past = exchange(
        "GET",
        &format!("{one}/revisions/1"),
        Value::Null,
        200,
        json!({"data":full}),
        |p| p.document_revision("sp_1", "doc_1", 1),
    )
    .unwrap();
    assert_eq!(past.body, "Earlier text");
    exchange(
        "POST",
        &format!("{one}/revisions/1/restore"),
        json!({"base_revision":2}),
        200,
        doc.clone(),
        |p| p.restore_document_revision("sp_1", "doc_1", 1, 2),
    )
    .unwrap();
    exchange(
        "POST",
        &format!("{one}/archive"),
        json!({}),
        200,
        doc.clone(),
        |p| p.archive_document("sp_1", "doc_1"),
    )
    .unwrap();
    exchange(
        "POST",
        &format!("{one}/restore"),
        json!({}),
        200,
        doc,
        |p| p.restore_document("sp_1", "doc_1"),
    )
    .unwrap();
    exchange("DELETE", &one, Value::Null, 204, Value::Null, |p| {
        p.remove_document("sp_1", "doc_1")
    })
    .unwrap();
}
