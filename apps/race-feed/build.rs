use molecule_codegen::{Compiler, Language};
fn main() {
    println!("cargo:rerun-if-changed=../../contracts/race/schemas");
    Compiler::new()
        .generate_code(Language::Rust)
        .input_schema_file("../../contracts/race/schemas/race.mol")
        .output_dir(std::env::var_os("OUT_DIR").unwrap())
        .run()
        .expect("generate bindings from the contract schema");
}
