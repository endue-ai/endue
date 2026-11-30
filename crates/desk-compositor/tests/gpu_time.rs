//! What a frame takes the GPU (#898): a frame asked about (`Compositor::time_frame`) says it some
//! calls of `Compositor::gpu_times` after the GPU is done with it, by the number it was given. Every
//! test has a device of its own, and they take turns.

mod support;

use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use desk_compositor::faults::{self, Health};
use desk_compositor::headless::{Headless, Target};
use desk_compositor::*;
use support::{FORMAT, SIZE, own_gpu};

/// One device at a time in this binary (`support::gpu` says why).
fn turn() -> MutexGuard<'static, ()> {
    static TURN: Mutex<()> = Mutex::new(());
    TURN.lock().unwrap_or_else(|e| e.into_inner())
}

/// A device that can time what it draws, if the adapter can.
fn timing(test: &str) -> Option<Headless> {
    let gpu = own_gpu(test)?;
    if gpu
        .device
        .features()
        .contains(wgpu::Features::TIMESTAMP_QUERY)
    {
        return Some(gpu);
    }
    eprintln!("{test}: skipped, {} has no timestamps", gpu.adapter.name);
    None
}

/// A device on the same kind of adapter that was not asked to time anything.
fn untimed() -> Option<(wgpu::Device, wgpu::Queue)> {
    let software = std::env::var("DESK_COMPOSITOR_ADAPTER").is_ok_and(|v| v == "software");
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::from_env().unwrap_or(wgpu::Backends::PRIMARY),
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let options = wgpu::RequestAdapterOptions {
        force_fallback_adapter: software,
        ..Default::default()
    };
    let adapter = pollster::block_on(instance.request_adapter(&options)).ok()?;
    let descriptor = wgpu::DeviceDescriptor {
        required_limits: wgpu::Limits::downlevel_defaults().using_resolution(adapter.limits()),
        ..Default::default()
    };
    pollster::block_on(adapter.request_device(&descriptor)).ok()
}

/// A few panels, the compositor, and what it draws them into.
struct Desk {
    compositor: Compositor,
    target: Target,
    scene: Scene,
}

impl Desk {
    fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Desk {
        let mut scene = Scene::new(SIZE.0, SIZE.1);
        for n in 0..8 {
            let rect = Rect::new(n as f32 * 8.0, n as f32 * 8.0, 120.0, 80.0);
            (scene.insert(
                scene.root(),
                RectNode::new(rect, Color::rgba8(40, 90, 160, 255)),
            ))
            .unwrap();
        }
        Desk {
            compositor: Compositor::new(device, queue, FORMAT),
            target: Target::new(device, SIZE, FORMAT),
            scene,
        }
    }

    /// Draw the desk whole.
    fn draw(&mut self) {
        self.compositor.invalidate();
        let stats = (self.compositor).render(&self.scene, &self.target.view, SIZE);
        assert!(stats.drawn);
    }

    /// The frames the GPU's times have come for, once it is done: one call has their timestamps
    /// copied, and the next reads them.
    fn timed(&mut self) -> Vec<u64> {
        let mut times = Vec::new();
        for _ in 0..2 {
            faults::wait(self.compositor.device()).unwrap();
            times.extend(self.compositor.gpu_times());
        }
        for time in &times {
            assert!(time.took > Duration::ZERO, "{time:?}");
            assert!(time.took < Duration::from_secs(5), "{time:?}");
        }
        times.iter().map(|time| time.frame).collect()
    }
}

#[test]
fn a_drawn_frame_says_which_it_is_and_what_it_took_the_gpu() {
    let _turn = turn();
    let Some(gpu) = timing("drawn") else { return };
    let mut desk = Desk::new(&gpu.device, &gpu.queue);
    desk.compositor.time_frame(41);
    desk.draw();
    assert_eq!(desk.timed(), [41]);
    assert_eq!(desk.timed(), [0u64; 0], "each is told once");
    for n in 42..45 {
        desk.compositor.time_frame(n);
        desk.draw();
    }
    assert_eq!(desk.timed(), [42, 43, 44]);
}

/// The pass that begins such a frame is not the one that ends it (ADR 0424).
#[test]
fn a_frame_with_layers_has_a_time() {
    let _turn = turn();
    let Some(gpu) = timing("layers") else { return };
    let mut desk = Desk::new(&gpu.device, &gpu.queue);
    for y in [0.0, 60.0] {
        let fading = GroupNode {
            opacity: 0.5,
            ..GroupNode::default()
        };
        let group = desk.scene.insert(desk.scene.root(), fading).unwrap();
        for x in [0.0, 40.0] {
            let rect = RectNode::new(Rect::new(x, y, 60.0, 50.0), Color::WHITE);
            desk.scene.insert(group, rect).unwrap();
        }
    }
    desk.compositor.time_frame(3);
    desk.draw();
    assert_eq!(desk.timed(), [3]);
}

/// Nor is it in one with a backdrop (ADR 0425).
#[test]
fn a_frame_with_a_backdrop_has_a_time() {
    let _turn = turn();
    let Some(gpu) = timing("a backdrop") else {
        return;
    };
    let mut desk = Desk::new(&gpu.device, &gpu.queue);
    let glass = RectNode {
        backdrop: 9.0,
        ..RectNode::new(Rect::new(40.0, 30.0, 90.0, 70.0), Color::TRANSPARENT)
    };
    desk.scene.insert(desk.scene.root(), glass).unwrap();
    desk.compositor.time_frame(5);
    desk.draw();
    assert_eq!(desk.timed(), [5]);
}

#[test]
fn a_frame_not_drawn_or_not_asked_about_has_no_time() {
    let _turn = turn();
    let Some(gpu) = timing("not drawn") else {
        return;
    };
    let mut desk = Desk::new(&gpu.device, &gpu.queue);
    desk.draw();
    assert_eq!(desk.timed(), [0u64; 0], "not asked about");
    desk.compositor.time_frame(7);
    let still = (desk.compositor).render(&desk.scene, &desk.target.view, SIZE);
    assert!(!still.drawn);
    assert_eq!(desk.timed(), [0u64; 0], "not drawn");
    desk.draw();
    assert_eq!(desk.timed(), [0u64; 0], "the next frame is not that one");
}

#[test]
fn frames_nobody_reads_the_times_of_are_drawn_and_later_ones_timed_again() {
    let _turn = turn();
    let Some(gpu) = timing("unread") else { return };
    let mut desk = Desk::new(&gpu.device, &gpu.queue);
    for n in 0..20 {
        desk.compositor.time_frame(n);
        desk.draw();
    }
    let first = desk.timed();
    assert!(!first.is_empty() && first.len() < 20, "{first:?}");
    assert!(first.is_sorted(), "{first:?}");
    desk.compositor.time_frame(20);
    desk.draw();
    assert_eq!(desk.timed(), [20]);
}

#[test]
fn a_device_that_cannot_time_gives_none_and_no_fault() {
    let _turn = turn();
    if own_gpu("cannot time").is_none() {
        return;
    }
    let Some((device, queue)) = untimed() else {
        eprintln!("cannot time: skipped, no second device");
        return;
    };
    let told = Arc::new(Mutex::new(Vec::new()));
    let theirs = Arc::clone(&told);
    let health = Health::watch(&device, move |fault| {
        theirs.lock().unwrap().push(fault.clone());
    });
    let mut desk = Desk::new(&device, &queue);
    desk.compositor.time_frame(1);
    desk.draw();
    assert_eq!(desk.timed(), [0u64; 0]);
    assert_eq!(health.faults(), 0);
    assert!(told.lock().unwrap().is_empty());
}

#[test]
fn a_compositor_that_moves_to_another_device_times_its_frames_there() {
    let _turn = turn();
    let Some(first) = timing("moves") else { return };
    let mut desk = Desk::new(&first.device, &first.queue);
    desk.compositor.time_frame(1);
    desk.draw();
    first.device.destroy();
    let _ = faults::wait(&first.device);
    let Some(second) = timing("moves") else {
        return;
    };
    (desk.compositor).remake(&second.device, &second.queue, FORMAT);
    desk.target = Target::new(&second.device, SIZE, FORMAT);
    desk.compositor.time_frame(2);
    desk.draw();
    assert_eq!(desk.timed(), [2], "the lost device's never comes");
}
