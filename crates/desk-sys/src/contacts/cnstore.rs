//! The macOS contacts source over the Contacts framework: one `CNContactStore`, read only.
//!
//! objc2's Contacts bindings mark every method `unsafe` because their generator cannot prove the
//! Objective-C contracts; each block here calls a getter, a key constant or the enumeration with the
//! arguments Contacts documents. Nothing unsafe leaves the module: `Store` is a safe
//! `ContactsSource`, and no read reaches the store before the OS grants access.
//!
//! The app needs `NSContactsUsageDescription` in its Info.plist before it calls `request_access`;
//! without it macOS ends the process. A contact's note needs Apple's notes entitlement: without it
//! the fetch with notes fails, and the read is made again without them.
#![allow(unsafe_code)]

use std::cell::RefCell;
use std::ptr::NonNull;
use std::sync::{Mutex, MutexGuard, mpsc};

use block2::{RcBlock, StackBlock};
use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::{Bool, ProtocolObject};
use objc2::{AllocAnyThread, Message};
use objc2_contacts::{
    CNAuthorizationStatus, CNContact, CNContactBirthdayKey, CNContactEmailAddressesKey,
    CNContactFetchRequest, CNContactFormatter, CNContactFormatterStyle, CNContactIdentifierKey,
    CNContactNoteKey, CNContactOrganizationNameKey, CNContactPhoneNumbersKey, CNContactStore,
    CNContactThumbnailImageDataKey, CNEntityType, CNKeyDescriptor,
};
use objc2_foundation::{NSArray, NSError, NSString};

use super::{Authorization, Contact, ContactsSource, Fields, denied, fallback_name, sort};
use crate::{Error, ErrorCode};

/// The largest photo kept; a bigger thumbnail is left out.
const MAX_PHOTO: usize = 64 * 1024;

pub(super) struct Store {
    store: Mutex<Inner>,
}

struct Inner(Retained<CNContactStore>);

// SAFETY: `CNContactStore` has no thread affinity (Apple tells callers to fetch off the main
// thread), and the mutex lets one thread at a time use it.
unsafe impl Send for Inner {}

impl Store {
    pub(super) fn new() -> Self {
        // SAFETY: `new` is `[[CNContactStore alloc] init]`; it reads nothing and never prompts.
        let store = unsafe { CNContactStore::new() };
        Self {
            store: Mutex::new(Inner(store)),
        }
    }

    fn store(&self) -> MutexGuard<'_, Inner> {
        self.store.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn fetch(&self, fields: Fields) -> Result<Vec<Contact>, Error> {
        let store = self.store();
        autoreleasepool(|_| {
            // SAFETY: the key constants are immutable NSStrings Contacts exports; the formatter's
            // descriptor is the documented way to fetch what a full name needs.
            let request = unsafe {
                let mut keys: Vec<Retained<ProtocolObject<dyn CNKeyDescriptor>>> =
                    vec![CNContactFormatter::descriptorForRequiredKeysForStyle(
                        CNContactFormatterStyle::FullName,
                    )];
                let mut add =
                    |key: &NSString| keys.push(ProtocolObject::from_retained(key.retain()));
                add(CNContactIdentifierKey);
                add(CNContactEmailAddressesKey);
                add(CNContactPhoneNumbersKey);
                add(CNContactOrganizationNameKey);
                if fields.notes {
                    add(CNContactNoteKey);
                }
                if fields.birthdays {
                    add(CNContactBirthdayKey);
                }
                if fields.photos {
                    add(CNContactThumbnailImageDataKey);
                }
                let keys = NSArray::from_retained_slice(&keys);
                CNContactFetchRequest::initWithKeysToFetch(CNContactFetchRequest::alloc(), &keys)
            };
            let found = RefCell::new(Vec::new());
            let block = StackBlock::new(|contact: NonNull<CNContact>, _stop: NonNull<Bool>| {
                // SAFETY: Contacts passes a live contact for the call.
                let contact = unsafe { contact.as_ref() };
                found.borrow_mut().push(convert(contact, fields));
            });
            let mut error: Option<Retained<NSError>> = None;
            // SAFETY: the request fetches the keys `convert` reads; the block lives for the call.
            let done = unsafe {
                store.0.enumerateContactsWithFetchRequest_error_usingBlock(
                    &request,
                    Some(&mut error),
                    &block,
                )
            };
            if !done {
                let why = error.map(|e| e.localizedDescription().to_string());
                return Err(Error::new(
                    ErrorCode::IoError,
                    format!(
                        "Contacts did not list the contacts: {}",
                        why.unwrap_or_default()
                    ),
                ));
            }
            Ok(found.into_inner())
        })
    }
}

impl ContactsSource for Store {
    fn authorization(&self) -> Authorization {
        // SAFETY: a class method that reads the app's status and never prompts.
        let status =
            unsafe { CNContactStore::authorizationStatusForEntityType(CNEntityType::Contacts) };
        match status {
            CNAuthorizationStatus::NotDetermined => Authorization::NotDetermined,
            CNAuthorizationStatus::Restricted => Authorization::Restricted,
            CNAuthorizationStatus::Authorized => Authorization::Authorized,
            CNAuthorizationStatus::Limited => Authorization::Limited,
            _ => Authorization::Denied,
        }
    }

    fn request_access(&self) -> Result<Authorization, Error> {
        if self.authorization() != Authorization::NotDetermined {
            return Ok(self.authorization());
        }
        let (sender, receiver) = mpsc::channel::<()>();
        let completion = RcBlock::new(move |_granted: Bool, _error: *mut NSError| {
            let _ = sender.send(());
        });
        {
            let store = self.store();
            // SAFETY: `completion` is a live block of the handler's signature; Contacts copies it
            // and calls it once, on a queue of its own.
            unsafe {
                store.0.requestAccessForEntityType_completionHandler(
                    CNEntityType::Contacts,
                    &completion,
                );
            }
        }
        drop(completion);
        receiver.recv().map_err(|_| {
            Error::new(
                ErrorCode::IoError,
                "Contacts dropped the access request without answering",
            )
        })?;
        Ok(self.authorization())
    }

    fn contacts(&self, fields: Fields) -> Result<Vec<Contact>, Error> {
        let authorization = self.authorization();
        if !authorization.can_read() {
            return Err(denied(authorization));
        }
        let mut found = match self.fetch(fields) {
            // Notes need an entitlement the app may not have: the rest still reads.
            Err(_) if fields.notes => self.fetch(Fields {
                notes: false,
                ..fields
            })?,
            other => other?,
        };
        sort(&mut found);
        Ok(found)
    }
}

/// One contact, with the fields asked for.
fn convert(contact: &CNContact, fields: Fields) -> Contact {
    let text = |s: Retained<NSString>| Some(s.to_string()).filter(|s| !s.trim().is_empty());
    // SAFETY: each getter reads a key the fetch request asked for.
    unsafe {
        let name =
            CNContactFormatter::stringFromContact_style(contact, CNContactFormatterStyle::FullName)
                .and_then(text);
        let emails = contact
            .emailAddresses()
            .iter()
            .filter_map(|v| text(v.value()))
            .collect();
        let phones = contact
            .phoneNumbers()
            .iter()
            .filter_map(|v| text(v.value().stringValue()))
            .collect();
        let mut out = Contact {
            id: contact.identifier().to_string(),
            name: String::new(),
            emails,
            phones,
            org: text(contact.organizationName()),
            note: fields.notes.then(|| text(contact.note())).flatten(),
            birthday: None,
            photo: None,
        };
        if fields.birthdays {
            out.birthday = contact.birthday().and_then(|date| {
                let (year, month, day) = (date.year(), date.month(), date.day());
                let undefined = isize::MAX;
                if month == undefined || day == undefined {
                    return None;
                }
                Some(if year == undefined {
                    format!("--{month:02}-{day:02}")
                } else {
                    format!("{year:04}-{month:02}-{day:02}")
                })
            });
        }
        if fields.photos {
            out.photo = contact
                .thumbnailImageData()
                .map(|data| data.to_vec())
                .filter(|bytes| bytes.len() <= MAX_PHOTO);
        }
        out.name = name.unwrap_or_else(|| fallback_name(&out));
        out
    }
}
