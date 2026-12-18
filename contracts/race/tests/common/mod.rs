use ckb_testtool::{
    ckb_script::{ScriptError, TransactionScriptError},
    ckb_types::{core::TransactionView, packed::*, prelude::*},
    context::Context,
};

// Encode the published Molecule layout independently of the contract's generated reader.
pub fn table(fields: &[Vec<u8>]) -> Vec<u8> {
    let mut offset = 4 + 4 * fields.len();
    let size = offset + fields.iter().map(Vec::len).sum::<usize>();
    let mut bytes = (size as u32).to_le_bytes().to_vec();
    for field in fields {
        bytes.extend((offset as u32).to_le_bytes());
        offset += field.len();
    }
    for field in fields {
        bytes.extend(field);
    }
    bytes
}

pub fn typed(lock: &Script, ty: Option<Script>, cap: u64) -> CellOutput {
    CellOutput::new_builder()
        .lock(lock.clone())
        .type_(ScriptOpt::new_builder().set(ty).build())
        .capacity(cap.pack())
        .build()
}

pub fn verify(ctx: &Context, tx: &TransactionView) -> Result<u64, i8> {
    ctx.verify_tx(tx, 100_000_000).map_err(|err| {
        let script = err
            .root_cause()
            .downcast_ref::<TransactionScriptError>()
            .unwrap_or_else(|| panic!("unexpected CKB error: {err}"));
        match script.script_error() {
            ScriptError::ValidationFailure(_, code) => *code,
            other => panic!("unexpected VM error: {other}"),
        }
    })
}
