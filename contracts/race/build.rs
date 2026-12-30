use molecule_codegen::{Compiler, Language};
use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=schemas/race.mol");
    println!("cargo:rerun-if-changed=schemas/blockchain.mol");
    println!("cargo:rerun-if-env-changed=RACE_FEE_CEILING_SHANNONS");
    let output = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    Compiler::new()
        .generate_code(Language::Rust)
        .input_schema_file("schemas/race.mol")
        .output_dir(&output)
        .run()
        .expect("compile race schema");
    if env::var_os("CARGO_FEATURE_CKB_VM").is_some() {
        let ceiling: u64 = env::var("RACE_FEE_CEILING_SHANNONS")
            .expect(
                "select the deployment fee ceiling, or run make check for the PoC configuration",
            )
            .parse()
            .expect("fee ceiling in shannons");
        fs::write(
            output.join("fee.rs"),
            format!("const FEE_CEILING: u64 = {ceiling};"),
        )
        .unwrap();
    }
}
