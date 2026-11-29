fn main() {
    #[cfg(windows)]
    {
        // `tauri-plugin-dialog` (`rfd`) imports `TaskDialogIndirect` from ComCtl32 v6.
        // `tauri_build` embeds the manifest for the app binary, so pass the dependency
        // to `cargo test` harnesses as well.
        println!(
            "cargo:rustc-link-arg=/MANIFESTDEPENDENCY:type='win32' name='Microsoft.Windows.Common-Controls' version='6.0.0.0' processorArchitecture='*' publicKeyToken='6595b64144ccf1df' language='*'"
        );
    }
    tauri_build::build()
}
