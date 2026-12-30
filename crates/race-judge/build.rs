use molecule_codegen::{Compiler, Language};

fn main() {
    println!("cargo:rerun-if-changed=schemas/pool_map.mol");
    Compiler::new()
        .generate_code(Language::Rust)
        .input_schema_file("schemas/pool_map.mol")
        .output_dir_set_default()
        .run()
        .expect("compile pool map schema");
}
