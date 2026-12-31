fn main() {
    // Tauri does not watch the icon: without this a new one stays out of the exe until something else changes.
    println!("cargo::rerun-if-changed=icons/icon.ico");
    // Naming the commands here makes Tauri check them against the capability file instead of allowing them all.
    let manifest = tauri_build::AppManifest::new().commands(&[
        "snapshot",
        "window_ready",
        "dock_intent",
        "island_intent",
        "settings_intent",
        "update_intent",
    ]);
    if let Err(error) = tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest)) {
        println!("cargo::error={error:#}");
    }
}
