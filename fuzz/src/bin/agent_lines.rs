#![no_main]

libfuzzer_sys::fuzz_target!(|bytes: &[u8]| desk_core::fuzzing::agent_lines(bytes));
