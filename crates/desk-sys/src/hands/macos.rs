//! The macOS hand tracker: AVFoundation's camera grant, an `AVCaptureSession` on the default camera
//! at 640 by 480 with Center Stage off (its framing would move the points), a video data output
//! whose delegate hands each frame to Vision (`vision.rs`) on a serial queue of its own, and a
//! watch that ends the tracking when the camera stops or the grant is taken back.
//!
//! Like `audio/avfoundation.rs`, this module is allowed `unsafe` (the workspace denies it everywhere
//! else): objc2 marks the framework's exported constants and most capture methods `unsafe`, and the
//! delegate is a class of our own. Nothing unsafe leaves the module.
//!
//! The app needs `NSCameraUsageDescription` in its Info.plist before it calls `request_access`;
//! without it macOS ends the process. Reading the status never prompts.
#![allow(unsafe_code)]

mod vision;

use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use block2::RcBlock;
use dispatch2::{DispatchQueue, DispatchRetained};
use objc2::rc::Retained;
use objc2::runtime::{Bool, NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{AllocAnyThread, DefinedClass, available, define_class, msg_send};
use objc2_av_foundation::{
    AVAuthorizationStatus, AVCaptureCenterStageControlMode, AVCaptureConnection, AVCaptureDevice,
    AVCaptureDeviceInput, AVCaptureOutput, AVCaptureSession, AVCaptureSessionPreset640x480,
    AVCaptureVideoDataOutput, AVCaptureVideoDataOutputSampleBufferDelegate, AVMediaType,
    AVMediaTypeVideo,
};
use objc2_core_media::CMSampleBuffer;
use objc2_core_video::{CVPixelBufferGetHeight, CVPixelBufferGetWidth};

use super::{
    ASPECT, Authorization, End, Frame, OnEnd, OnFrame, Tracker, Tracking, interval, is_due,
};
use crate::{Error, ErrorCode};

/// How often the watch checks that the camera still runs and is still granted.
const WATCH: Duration = Duration::from_millis(500);

/// The camera with Vision's hand pose.
pub(super) struct CameraTracker;

impl Tracker for CameraTracker {
    fn has_camera(&self) -> bool {
        camera().is_some()
    }

    fn authorization(&self) -> Authorization {
        authorization()
    }

    fn request_access(&self) -> Result<Authorization, Error> {
        request_access()
    }

    fn start(
        &self,
        fps: u32,
        on_frame: OnFrame,
        on_end: OnEnd,
    ) -> Result<Box<dyn Tracking>, Error> {
        if authorization() != Authorization::Authorized {
            let denied = "the camera is not granted";
            return Err(Error::new(ErrorCode::PermissionDenied, denied));
        }
        let feed = Arc::new(Feed::new(on_frame, interval(fps)));
        let held = open(Arc::clone(&feed))?;
        let (stop, stopped) = mpsc::channel::<()>();
        thread::Builder::new()
            .name("desk-hands-watch".to_owned())
            .spawn(move || watch(held, feed, stopped, on_end))
            .map_err(|e| {
                Error::new(
                    ErrorCode::IoError,
                    format!("no thread to watch the camera: {e}"),
                )
            })?;
        Ok(Box::new(CameraTracking { stop: Some(stop) }))
    }
}

/// What a running capture holds: AVFoundation keeps the delegate weakly, so it lives here.
struct Held {
    session: Retained<AVCaptureSession>,
    _output: Retained<AVCaptureVideoDataOutput>,
    _delegate: Retained<Delegate>,
    _queue: DispatchRetained<DispatchQueue>,
}

// SAFETY: AVCaptureSession may be started and stopped from any thread (Apple asks for a background
// one, as the watch is); the output, the delegate and the queue are only kept alive here.
unsafe impl Send for Held {}

fn open(feed: Arc<Feed>) -> Result<Held, Error> {
    let no_camera = || Error::new(ErrorCode::NotFound, "this computer has no camera");
    let device = camera().ok_or_else(no_camera)?;
    if available!(macos = 12.3) {
        // SAFETY: class setters of the app's own Center Stage control, present from macOS 12.3.
        unsafe {
            AVCaptureDevice::setCenterStageControlMode(AVCaptureCenterStageControlMode::App);
            AVCaptureDevice::setCenterStageEnabled(false);
        }
    }
    // SAFETY: opens the device just found for capture; an error comes back as NSError.
    let input =
        unsafe { AVCaptureDeviceInput::deviceInputWithDevice_error(&device) }.map_err(|e| {
            let why = e.localizedDescription().to_string();
            Error::new(
                ErrorCode::IoError,
                format!("the camera did not open: {why}"),
            )
        })?;
    // SAFETY: a new session and output, configured between begin and commit before they run.
    let (session, output) = unsafe { (AVCaptureSession::new(), AVCaptureVideoDataOutput::new()) };
    let delegate = Delegate::new(feed);
    let queue = DispatchQueue::new("ai.endue.desk.hands", None);
    // SAFETY: as above; the delegate conforms to the protocol, and the queue is serial, as the output
    // requires for frames to arrive in order.
    let added = unsafe {
        session.beginConfiguration();
        let preset = AVCaptureSessionPreset640x480;
        if session.canSetSessionPreset(preset) {
            session.setSessionPreset(preset);
        }
        let can_input = session.canAddInput(&input);
        if can_input {
            session.addInput(&input);
        }
        output.setAlwaysDiscardsLateVideoFrames(true);
        output.setSampleBufferDelegate_queue(
            Some(ProtocolObject::from_ref(&*delegate)),
            Some(&queue),
        );
        let can_output = session.canAddOutput(&output);
        if can_output {
            session.addOutput(&output);
        }
        session.commitConfiguration();
        can_input && can_output
    };
    if !added {
        return Err(Error::new(
            ErrorCode::IoError,
            "the camera cannot be captured now",
        ));
    }
    // SAFETY: starts the configured session; it blocks until the camera runs or fails.
    let running = unsafe {
        session.startRunning();
        session.isRunning()
    };
    if !running {
        return Err(Error::new(ErrorCode::IoError, "the camera did not start"));
    }
    Ok(Held {
        session,
        _output: output,
        _delegate: delegate,
        _queue: queue,
    })
}

/// Waits for the stop, checking the camera and the grant meanwhile; then closes the camera and
/// says why it ended, once.
fn watch(held: Held, feed: Arc<Feed>, stopped: mpsc::Receiver<()>, on_end: OnEnd) {
    let end = loop {
        match stopped.recv_timeout(WATCH) {
            Ok(()) | Err(RecvTimeoutError::Disconnected) => break End::Stopped,
            Err(RecvTimeoutError::Timeout) => {}
        }
        if authorization() != Authorization::Authorized {
            break End::Revoked;
        }
        // SAFETY: a plain read of the session's state.
        if !unsafe { held.session.isRunning() } {
            break End::Device("the camera stopped".to_owned());
        }
    };
    feed.close();
    // SAFETY: stops the session this watch owns; it blocks until the camera is closed.
    unsafe { held.session.stopRunning() };
    drop(held);
    on_end(end);
}

struct CameraTracking {
    stop: Option<mpsc::Sender<()>>,
}

impl Tracking for CameraTracking {
    fn stop(mut self: Box<Self>) {
        self.stop.take().map(|stop| stop.send(()));
    }
}

impl Drop for CameraTracking {
    fn drop(&mut self) {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
    }
}

/// Where frames go: at most one every `every`, until the tracking closes it.
struct Feed {
    on_frame: Mutex<Option<OnFrame>>,
    started: Instant,
    last: Mutex<Option<Instant>>,
    every: Duration,
}

impl Feed {
    fn new(on_frame: OnFrame, every: Duration) -> Self {
        Self {
            on_frame: Mutex::new(Some(on_frame)),
            started: Instant::now(),
            last: Mutex::new(None),
            every,
        }
    }

    fn frame(&self, buffer: &CMSampleBuffer) {
        let now = Instant::now();
        {
            let mut last = lock(&self.last);
            if last.is_some_and(|last| !is_due(now.duration_since(last), self.every)) {
                return;
            }
            *last = Some(now);
        }
        if lock(&self.on_frame).is_none() {
            return;
        }
        let hands = vision::hands(buffer);
        let frame = Frame {
            at: now.duration_since(self.started),
            aspect: aspect(buffer),
            hands,
        };
        if let Some(on_frame) = lock(&self.on_frame).as_mut() {
            on_frame(frame);
        }
    }

    fn close(&self) {
        lock(&self.on_frame).take();
    }
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and `Delegate` does not implement `Drop`.
    #[unsafe(super(NSObject))]
    #[name = "DeskSysHandsDelegate"]
    #[ivars = Arc<Feed>]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    unsafe impl AVCaptureVideoDataOutputSampleBufferDelegate for Delegate {
        #[unsafe(method(captureOutput:didOutputSampleBuffer:fromConnection:))]
        fn did_output(
            &self,
            _output: &AVCaptureOutput,
            buffer: &CMSampleBuffer,
            _connection: &AVCaptureConnection,
        ) {
            self.ivars().frame(buffer);
        }
    }
);

impl Delegate {
    fn new(feed: Arc<Feed>) -> Retained<Self> {
        let this = Self::alloc().set_ivars(feed);
        // SAFETY: NSObject's designated initializer, on an allocation with its ivars set.
        unsafe { msg_send![super(this), init] }
    }
}

/// The status of the camera grant. Never prompts.
fn authorization() -> Authorization {
    let Some(video) = video() else {
        return Authorization::Restricted;
    };
    // SAFETY: a class method that reads the grant for video, one of the media types it takes.
    let status = unsafe { AVCaptureDevice::authorizationStatusForMediaType(video) };
    match status {
        AVAuthorizationStatus::NotDetermined => Authorization::NotDetermined,
        AVAuthorizationStatus::Denied => Authorization::Denied,
        AVAuthorizationStatus::Authorized => Authorization::Authorized,
        // `Restricted`, and any status a later macOS adds: no capture, and asking won't help.
        _ => Authorization::Restricted,
    }
}

/// Show the OS prompt if the person was never asked, and wait for the answer.
fn request_access() -> Result<Authorization, Error> {
    let before = authorization();
    if before != Authorization::NotDetermined {
        return Ok(before);
    }
    let Some(video) = video() else {
        return Ok(Authorization::Restricted);
    };
    let (sender, receiver) = mpsc::channel::<()>();
    let handler = RcBlock::new(move |_granted: Bool| {
        let _ = sender.send(());
    });
    // SAFETY: video is a media type the method takes, and `handler` is a live block of the handler's
    // signature, which AVFoundation copies and calls once on a queue of its own.
    unsafe { AVCaptureDevice::requestAccessForMediaType_completionHandler(video, &handler) };
    drop(handler);
    receiver.recv().map_err(|_| {
        let dropped = "AVFoundation dropped the camera request without answering";
        Error::new(ErrorCode::IoError, dropped)
    })?;
    Ok(authorization())
}

/// The camera the system would open, if one is connected. Never prompts.
fn camera() -> Option<Retained<AVCaptureDevice>> {
    // SAFETY: a class method taking a media type the framework exports.
    video().and_then(|video| unsafe { AVCaptureDevice::defaultDeviceWithMediaType(video) })
}

/// The width of the frame's picture over its height: a camera that cannot do 640 by 480 keeps a
/// shape of its own.
fn aspect(buffer: &CMSampleBuffer) -> f64 {
    // SAFETY: a plain read of the live sample buffer AVFoundation handed the delegate.
    let Some(picture) = (unsafe { buffer.image_buffer() }) else {
        return ASPECT;
    };
    let side = |pixels: usize| u32::try_from(pixels).ok().filter(|n| *n > 0);
    match (
        side(CVPixelBufferGetWidth(&picture)),
        side(CVPixelBufferGetHeight(&picture)),
    ) {
        (Some(width), Some(height)) => f64::from(width) / f64::from(height),
        _ => ASPECT,
    }
}

/// `AVMediaTypeVideo`; `None` only if the framework does not export it.
fn video() -> Option<&'static AVMediaType> {
    // SAFETY: an immutable NSString the framework exports and never frees.
    unsafe { AVMediaTypeVideo }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}
