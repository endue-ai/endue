#![no_main]

libfuzzer_sys::fuzz_target!(|bytes: &[u8]| desk_app_host::fuzzing::manifest(bytes));
