use super::*;

/// The process list as macOS's `ps -axo pid=,ppid=,rss=,pcpu=,comm=` prints it, with a desk at 501
/// and other programs around it.
const STATS: &str = "    1     0  13200   0.0 /sbin/launchd
  400     1   9000   1.0 /Applications/Other.app/Contents/MacOS/Other
  501     1 305000   4.2 /Applications/endue.app/Contents/MacOS/endue
  502   501 176000   6.1 /Applications/endue.app/Contents/Frameworks/endue Helper (GPU).app/Contents/MacOS/endue Helper (GPU)
  503   501 234000   2.5 /Applications/endue.app/Contents/Frameworks/endue Helper (Renderer).app/Contents/MacOS/endue Helper (Renderer)
  504   501  39000   0.1 /Applications/endue.app/Contents/Frameworks/endue Helper.app/Contents/MacOS/endue Helper
  505   501 1367000  0.0 /Applications/endue.app/Contents/Resources/eris-voice
  506   501   5800   0.0 -zsh
  507   506  80000  35.5 node
  508   400   7000   0.0 /Applications/Other.app/Contents/MacOS/Other Helper
";

/// The same processes' command lines, as `ps -axo pid=,args=` prints them.
const LINES: &str = "    1 /sbin/launchd
  400 /Applications/Other.app/Contents/MacOS/Other
  501 /Applications/endue.app/Contents/MacOS/endue
  502 /Applications/endue.app/Contents/Frameworks/endue Helper (GPU).app/Contents/MacOS/endue Helper (GPU) --type=gpu-process --gpu-preferences=UAAAAAAAAAAgAAAEAAAAAAAAAAAAAAAAAABgAAAAAAA=
  503 /Applications/endue.app/Contents/Frameworks/endue Helper (Renderer).app/Contents/MacOS/endue Helper (Renderer) --type=renderer --lang=en-US --renderer-client-id=7
  504 /Applications/endue.app/Contents/Frameworks/endue Helper.app/Contents/MacOS/endue Helper --type=utility --utility-sub-type=network.mojom.NetworkService --lang=en-US
  505 /Applications/endue.app/Contents/Resources/eris-voice --model /Users/someone/voice --token abc
  506 -zsh
  507 node /Users/someone/app/server.js
  508 /Applications/Other.app/Contents/MacOS/Other Helper --type=renderer
";

fn all() -> Vec<Row> {
    rows(STATS, LINES)
}

#[test]
fn the_two_lists_are_read_and_joined_by_pid_with_paths_whole() {
    let read = all();
    assert_eq!(read.len(), 10);
    assert_eq!(
        read[2],
        Row {
            pid: 501,
            parent: 1,
            rss_kib: 305_000,
            cpu: 4.2,
            program: "/Applications/endue.app/Contents/MacOS/endue".to_owned(),
            args: "/Applications/endue.app/Contents/MacOS/endue".to_owned(),
        }
    );
    assert!(read[3].program.ends_with("endue Helper (GPU)"));
    assert!(rows("   \npid ppid rss\n", "").is_empty());
}

#[test]
fn the_desk_and_every_process_under_it_each_once_with_its_kind_and_no_argument() {
    let programs = BTreeMap::from([(506, "endue.terminal".to_owned())]);
    let processes = desk_processes(501, &all(), &programs);
    let seen: Vec<(u64, DeskProcessKind, &str, Option<&str>)> = processes
        .iter()
        .map(|p| (p.pid, p.kind, p.name.as_str(), p.started_by.as_deref()))
        .collect();
    assert_eq!(
        seen,
        vec![
            (501, DeskProcessKind::Desk, "endue", None),
            (502, DeskProcessKind::Gpu, "endue Helper (GPU)", None),
            (503, DeskProcessKind::Page, "endue Helper (Renderer)", None),
            (
                504,
                DeskProcessKind::Utility,
                "network.mojom.NetworkService",
                None
            ),
            (505, DeskProcessKind::Helper, "eris-voice", None),
            (506, DeskProcessKind::Program, "zsh", Some("endue.terminal")),
            (
                507,
                DeskProcessKind::Program,
                "node",
                Some("endue.terminal")
            ),
        ]
    );
    let voice = &processes[4];
    assert_eq!(voice.rss_bytes, 1_367_000 * 1024);
    assert_eq!(voice.parent_pid, 501);
    let text = serde_json::to_string(&processes).unwrap();
    assert!(
        !text.contains("token") && !text.contains("someone"),
        "{text}"
    );
}

#[test]
fn a_desk_missing_from_the_list_has_no_processes() {
    assert!(desk_processes(999, &all(), &BTreeMap::new()).is_empty());
}

#[cfg(unix)]
#[test]
fn the_real_process_list_holds_this_process() {
    let rows = process_list().unwrap();
    let me = u64::from(std::process::id());
    let processes = desk_processes(me, &rows, &BTreeMap::new());
    assert_eq!(processes[0].pid, me);
    assert_eq!(processes[0].kind, DeskProcessKind::Desk);
    assert!(processes[0].rss_bytes > 0);
}
