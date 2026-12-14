//! Runs the tests of `build.rs`, the step that builds a destination into crok: cargo never compiles
//! a build script for testing, so it is included here as a module.

#[allow(dead_code)]
#[path = "../build.rs"]
mod build_script;
