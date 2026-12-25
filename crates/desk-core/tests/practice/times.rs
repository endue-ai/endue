//! How long Eris's calls take, from the call to its answer (`docs/qa/computer-latency.md`): the look
//! at the app and its window, the picture to compare, the act itself and the wait until the window
//! shows what it did.

use serde_json::{Value, json};

use super::desk::{Check, Desk};
use super::seen::{LIST, PAD, STILL, TRACK};
use super::table;

pub const CHECKS: &[Check] = &[("how_long_eris_waits_for_each_act", measured)];

fn measured(desk: &Desk) {
    let at = |(x, y): (i16, i16)| {
        let at = desk.window.on_screen((x, y));
        json!({ "x": at.x, "y": at.y })
    };
    let step = |n: usize| i16::try_from(n).unwrap_or(0) * 3;
    // She looks before each and does another thing each time, so none is held for having done
    // nothing before.
    let looks = |_| {
        desk.look(json!({ "maxWidth": 1280 })).unwrap();
        desk.window.quiet();
    };
    let acts = |name: &str, method: &str, params: &dyn Fn(usize) -> Value| {
        table::row(name, looks, |n| {
            desk.act(method, params(n)).unwrap();
        });
    };
    desk.takes_keys();
    // The first act in an app also opens the way to its controls, once.
    looks(0);
    desk.click(PAD.middle()).unwrap();
    table::head("Eris's call");
    acts(
        "press what changes the window",
        "computer.input.click",
        &|_| at(PAD.middle()),
    );
    acts("press what changes nothing", "computer.input.click", &|n| {
        at(STILL.at(20 + step(n), 20))
    });
    let text = |n| json!({ "text": format!("{n}{}", &"practice ".repeat(5)[..39]) });
    acts("type 40 letters", "computer.input.type", &text);
    // What is kept of the press is still on its way (ADR 0979).
    let press = |n| {
        looks(n);
        let pad = at(PAD.middle());
        desk.act("computer.input.click", pad).unwrap();
    };
    table::row("type 40 letters right after a press", press, |n| {
        desk.act("computer.input.type", text(n)).unwrap();
    });
    acts(
        "scroll 3 lines",
        "computer.input.scroll",
        &|_| json!({ "at": at(LIST.middle()), "dy": 3 }),
    );
    acts("drag 240 points", "computer.input.drag", &|n| {
        // There, and back again.
        let ends = [at(TRACK.at(20, 20)), at(TRACK.at(260, 20))];
        json!({ "from": ends[n % 2], "to": ends[(n + 1) % 2] })
    });
    table::row(
        "look at the display, at most 1280×800",
        |_| (),
        |_| {
            let most = json!({ "maxWidth": 1280, "maxHeight": 800 });
            desk.look(most).unwrap();
        },
    );
    desk.window.quiet();
}
