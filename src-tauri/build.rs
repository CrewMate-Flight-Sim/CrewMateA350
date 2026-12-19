fn main() {
    tauri_build::build();
    println!("cargo:rustc-link-lib=advapi32");
    println!("cargo:rerun-if-changed=icons/icon.ico");
}
