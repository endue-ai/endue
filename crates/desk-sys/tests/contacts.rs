//! Acceptance tests of #1106 for desk-sys: contacts on `FakeContacts`, never this computer's. A read
//! needs the OS's access, and the note, birthday and photo come back only when asked for.

use desk_sys::ErrorCode;
use desk_sys::contacts::fake::FakeContacts;
use desk_sys::contacts::{Authorization, Contact, ContactsSource, Fields};

fn accountant() -> Contact {
    Contact {
        id: "c-1".to_owned(),
        name: "Mina Seo".to_owned(),
        emails: vec!["mina@ledger.example".to_owned()],
        phones: vec!["+82 10-1234-5678".to_owned()],
        org: Some("Ledger & Co".to_owned()),
        note: Some("Taxes every March".to_owned()),
        birthday: Some("--03-14".to_owned()),
        photo: Some(vec![0x89, b'P', b'N', b'G']),
    }
}

#[test]
fn the_fake_answers_contacts_only_with_access() {
    let never = FakeContacts::new()
        .with_authorization(Authorization::NotDetermined)
        .with_answer(Authorization::Authorized)
        .with_contacts(vec![accountant()]);
    let refused = never.contacts(Fields::default()).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert_eq!(never.reads(), 0);
    assert_eq!(never.request_access().unwrap(), Authorization::Authorized);
    assert_eq!(never.contacts(Fields::default()).unwrap().len(), 1);
    // Asked once: the answer stands.
    assert_eq!(never.request_access().unwrap(), Authorization::Authorized);
    assert_eq!(never.asked(), 1);

    let denied = FakeContacts::new()
        .with_authorization(Authorization::NotDetermined)
        .with_answer(Authorization::Denied);
    assert_eq!(denied.request_access().unwrap(), Authorization::Denied);
    assert!(denied.contacts(Fields::default()).is_err());
    assert!(Authorization::Limited.can_read());
}

#[test]
fn fields_off_stay_out() {
    let source = FakeContacts::new().with_contacts(vec![accountant()]);
    let plain = &source.contacts(Fields::default()).unwrap()[0];
    assert_eq!(
        (
            plain.note.clone(),
            plain.birthday.clone(),
            plain.photo.clone()
        ),
        (None, None, None)
    );
    assert_eq!(plain.org.as_deref(), Some("Ledger & Co"));
    let all = Fields {
        notes: true,
        birthdays: true,
        photos: true,
    };
    assert_eq!(source.contacts(all).unwrap()[0], accountant());
    let birthdays = Fields {
        birthdays: true,
        ..Fields::default()
    };
    let one = &source.contacts(birthdays).unwrap()[0];
    assert_eq!(
        (one.birthday.as_deref(), one.note.as_deref()),
        (Some("--03-14"), None)
    );
}
