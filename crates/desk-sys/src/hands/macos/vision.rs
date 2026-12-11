//! A camera frame's hands through Vision: `VNDetectHumanHandPoseRequest` on the frame's sample
//! buffer, and each observation's 21 joints, its chirality and its confidence. Vision measures from
//! the bottom left of the frame as the camera took it; the points are turned to the top left and
//! mirrored, as the person sees themselves.

use objc2::AllocAnyThread;
use objc2::rc::autoreleasepool;
use objc2_core_media::CMSampleBuffer;
use objc2_foundation::{NSArray, NSDictionary};
use objc2_vision::{
    VNChirality, VNDetectHumanHandPoseRequest, VNHumanHandPoseObservation,
    VNHumanHandPoseObservationJointName, VNHumanHandPoseObservationJointNameIndexDIP,
    VNHumanHandPoseObservationJointNameIndexMCP, VNHumanHandPoseObservationJointNameIndexPIP,
    VNHumanHandPoseObservationJointNameIndexTip, VNHumanHandPoseObservationJointNameLittleDIP,
    VNHumanHandPoseObservationJointNameLittleMCP, VNHumanHandPoseObservationJointNameLittlePIP,
    VNHumanHandPoseObservationJointNameLittleTip, VNHumanHandPoseObservationJointNameMiddleDIP,
    VNHumanHandPoseObservationJointNameMiddleMCP, VNHumanHandPoseObservationJointNameMiddlePIP,
    VNHumanHandPoseObservationJointNameMiddleTip, VNHumanHandPoseObservationJointNameRingDIP,
    VNHumanHandPoseObservationJointNameRingMCP, VNHumanHandPoseObservationJointNameRingPIP,
    VNHumanHandPoseObservationJointNameRingTip, VNHumanHandPoseObservationJointNameThumbCMC,
    VNHumanHandPoseObservationJointNameThumbIP, VNHumanHandPoseObservationJointNameThumbMP,
    VNHumanHandPoseObservationJointNameThumbTip, VNHumanHandPoseObservationJointNameWrist,
    VNImageRequestHandler, VNRequest,
};

use super::super::{Hand, MAX_HANDS, POINTS, Point, Side};

/// The hands in one frame; none when Vision fails on it.
pub(super) fn hands(buffer: &CMSampleBuffer) -> Vec<Hand> {
    autoreleasepool(|_| {
        // SAFETY: a plain request object, made and configured before it is performed.
        let request = unsafe { VNDetectHumanHandPoseRequest::new() };
        // SAFETY: a setter of the request's own property.
        unsafe { request.setMaximumHandCount(MAX_HANDS) };
        let options = NSDictionary::new();
        // SAFETY: the buffer is the live sample buffer AVFoundation handed the delegate, and the
        // options dictionary is empty, so of the type the method expects.
        let handler = unsafe {
            VNImageRequestHandler::initWithCMSampleBuffer_options(
                VNImageRequestHandler::alloc(),
                buffer,
                &options,
            )
        };
        let request_ref: &VNRequest = &request;
        let requests = NSArray::from_slice(&[request_ref]);
        if handler.performRequests_error(&requests).is_err() {
            return Vec::new();
        }
        // SAFETY: reads the results of the request just performed.
        let Some(results) = (unsafe { request.results() }) else {
            return Vec::new();
        };
        results
            .iter()
            .map(|observation| hand(&observation))
            .collect()
    })
}

fn hand(observation: &VNHumanHandPoseObservation) -> Hand {
    let mut points = [Point::default(); POINTS];
    for (point, name) in points.iter_mut().zip(joint_names()) {
        // SAFETY: `name` is one of the hand joint names Vision exports.
        if let Ok(found) = unsafe { observation.recognizedPointForJointName_error(name) } {
            // SAFETY: plain reads of the recognized point's location and confidence.
            let (x, y, c) = unsafe { (found.x(), found.y(), found.confidence()) };
            *point = Point::clamped(1.0 - x, 1.0 - y, f64::from(c));
        }
    }
    // SAFETY: plain reads of the observation's own properties.
    let (chirality, score) = unsafe { (observation.chirality(), observation.confidence()) };
    let side = match chirality {
        VNChirality::Left => Side::Left,
        VNChirality::Right => Side::Right,
        _ => Side::Unknown,
    };
    Hand {
        side,
        score: f64::from(score).clamp(0.0, 1.0),
        points,
    }
}

/// Vision's joint names, in [`super::super::Joint`] order.
fn joint_names() -> [&'static VNHumanHandPoseObservationJointName; POINTS] {
    // SAFETY: immutable NSStrings the framework exports and never frees.
    unsafe {
        [
            VNHumanHandPoseObservationJointNameWrist,
            VNHumanHandPoseObservationJointNameThumbCMC,
            VNHumanHandPoseObservationJointNameThumbMP,
            VNHumanHandPoseObservationJointNameThumbIP,
            VNHumanHandPoseObservationJointNameThumbTip,
            VNHumanHandPoseObservationJointNameIndexMCP,
            VNHumanHandPoseObservationJointNameIndexPIP,
            VNHumanHandPoseObservationJointNameIndexDIP,
            VNHumanHandPoseObservationJointNameIndexTip,
            VNHumanHandPoseObservationJointNameMiddleMCP,
            VNHumanHandPoseObservationJointNameMiddlePIP,
            VNHumanHandPoseObservationJointNameMiddleDIP,
            VNHumanHandPoseObservationJointNameMiddleTip,
            VNHumanHandPoseObservationJointNameRingMCP,
            VNHumanHandPoseObservationJointNameRingPIP,
            VNHumanHandPoseObservationJointNameRingDIP,
            VNHumanHandPoseObservationJointNameRingTip,
            VNHumanHandPoseObservationJointNameLittleMCP,
            VNHumanHandPoseObservationJointNameLittlePIP,
            VNHumanHandPoseObservationJointNameLittleDIP,
            VNHumanHandPoseObservationJointNameLittleTip,
        ]
    }
}
