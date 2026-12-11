use std::path::Path;

fn main() {
    println!("cargo:rerun-if-env-changed=GROK_VERSION");
    println!("cargo:rerun-if-env-changed=CROK_VERSION");

    // The fork's release version at the repository root (shared with Crok Desktop and `crok upgrade`).
    // In an upstream checkout without VERSION, fall back to the crate's CARGO_PKG_VERSION.
    let release_file = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../VERSION");
    println!("cargo:rerun-if-changed={}", release_file.display());
    let crok_version = std::fs::read_to_string(&release_file)
        .map(|text| text.trim().to_string())
        .ok()
        .filter(|text| !text.is_empty())
        .or_else(|| std::env::var("CARGO_PKG_VERSION").ok())
        .unwrap_or_else(|| "0.0.0".to_string());
    println!("cargo:rustc-env=CROK_RELEASE_VERSION={crok_version}");
}
