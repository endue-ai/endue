//! The words in a screenshot through Vision (ADR 0898), on this Mac: nothing is sent anywhere. The
//! person's own languages are read first, then English, and Vision finds others by itself.

use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::NSObjectProtocol;
use objc2::{AllocAnyThread, sel};
use objc2_foundation::{NSArray, NSData, NSDictionary, NSLocale, NSString};
use objc2_vision::{
    VNImageRequestHandler, VNRecognizeTextRequest, VNRequest, VNRequestTextRecognitionLevel,
};

use crate::screen::Screenshot;
use crate::text::{TextLine, from_bottom};
use crate::{Error, ErrorCode};

/// The languages to read for: the person's, as Vision names them, and English.
fn languages(request: &VNRecognizeTextRequest) -> Retained<NSArray<NSString>> {
    // SAFETY: asks a live request what it supports.
    let supported = unsafe { request.supportedRecognitionLanguagesAndReturnError() };
    let supported: Vec<String> = supported
        .map(|list| list.iter().map(|tag| tag.to_string()).collect())
        .unwrap_or_default();
    let mut chosen: Vec<String> = Vec::new();
    let preferred = NSLocale::preferredLanguages();
    let english = NSString::from_str("en-US");
    for tag in preferred.iter().chain([english]) {
        let tag = tag.to_string();
        // `ko-KR` for `ko-US`, `zh-Hans` for `zh-Hans-KR`.
        let known = supported
            .iter()
            .find(|known| tag.starts_with(known.as_str()))
            .or_else(|| {
                let language = tag.split('-').next().unwrap_or(&tag);
                supported
                    .iter()
                    .find(|known| known.split('-').next() == Some(language))
            });
        if let Some(known) = known.filter(|known| !chosen.contains(known)) {
            chosen.push(known.clone());
        }
    }
    let chosen: Vec<_> = chosen.iter().map(|tag| NSString::from_str(tag)).collect();
    NSArray::from_retained_slice(&chosen)
}

/// Every line Vision reads in `shot`, where it is on the screen.
pub(super) fn read(shot: &Screenshot) -> Result<Vec<TextLine>, Error> {
    autoreleasepool(|_| {
        let request = VNRecognizeTextRequest::new();
        request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
        let languages = languages(&request);
        if !languages.is_empty() {
            request.setRecognitionLanguages(&languages);
        }
        // macOS 13 and later.
        if request.respondsToSelector(sel!(setAutomaticallyDetectsLanguage:)) {
            request.setAutomaticallyDetectsLanguage(true);
        }
        let handler = VNImageRequestHandler::initWithData_options(
            VNImageRequestHandler::alloc(),
            &NSData::with_bytes(&shot.png),
            &NSDictionary::new(),
        );
        let asked: &VNRequest = &request;
        handler
            .performRequests_error(&NSArray::from_slice(&[asked]))
            .map_err(|failed| {
                let why = failed.localizedDescription();
                Error::new(ErrorCode::IoError, format!("reading the text: {why}"))
            })?;
        let found = request.results().map(|lines| lines.to_vec());
        Ok(found
            .unwrap_or_default()
            .iter()
            .filter_map(|line| {
                let best = line.topCandidates(1).firstObject()?;
                // SAFETY: a plain read of the observation's own box.
                let area = unsafe { line.boundingBox() };
                Some(TextLine {
                    text: best.string().to_string(),
                    frame: from_bottom(
                        shot.bounds,
                        area.origin.x,
                        area.origin.y,
                        area.size.width,
                        area.size.height,
                    ),
                    confidence: Some(f64::from(best.confidence()).clamp(0.0, 1.0)),
                })
            })
            .collect())
    })
}
