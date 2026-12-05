# Working conventions for agents

This repository is the Bitcoin mining pool race: contract, transaction building, operator backend, settlement tool and pages, so that an operator can take the whole thing and run rounds. Read [README.md](README.md) for how the game works. The slice plan lives in `PLAN.md`, a local file that is not committed. If it is missing, ask the owner which slice comes next. Slice IDs from the plan stay out of commits, code and documents: readers of the repository cannot look them up.

## Boundaries

- **Depend on `btc-ckb-kit` only.** Verifying Bitcoin transactions, checking commitments and checking outputs by position all come from the kit. Do not write a second copy here. If the kit lacks something, add a slice to the kit first.
- **No dependency on `btc-ckb-pay`, and none the other way.** Anything both need goes into the kit.
- **Pin the kit by commit.** Reference `btc-ckb-kit` as a git dependency at a fixed revision of its main branch.
- **Networks, contract addresses and the SPV instance come from the deployment info, never from constants in code.** SPV instances do get replaced.
- **Test wallet private keys are never committed.**

## How to work

1. **One slice at a time.** Write the tests first, name them after the rule or case IDs in the design docs, then write the implementation.
2. **Done means `make check` is green.** It uses fixtures only and never touches the network. Checks that need testnet go under `make e2e` and are run by hand at milestones.
3. **A slice lands on main as one commit.** Work on a short-lived branch. The commit message says what is now possible and which rule IDs are covered. Refactors, toolchain changes and doc fixes get their own commits, never mixed with a feature.
4. **Update progress in the same commit.** Update the progress table in both READMEs, and tick the slice in your local `PLAN.md`.
5. **Negative tests must prove they can fail.** Every rule that guards funds has at least one negative test. Before committing, remove the rule temporarily, confirm the test turns red, then restore it. The detailed design has a table of what each rule stops; each row maps to one negative test.
6. **Stop and report when the implementation disagrees with the design docs.** Do not change a rule on your own. The design doc is fixed first, the code second.
7. **No empty directories or modules up front.** A directory appears with the first code that needs it.

## Languages

- English comes first. Code, comments, commit messages and this file are English only.
- Reader-facing documents exist in English and Chinese: `NAME.md` is English, `NAME.zh-CN.md` is the Chinese translation. Today that means the README; later also anything under `docs/`.
- Change both versions in the same commit. If they disagree, the English one wins.
- The design doc is the exception for now: `docs/design.zh-CN.md` exists in Chinese only, and it is the authority until an English version is added.
- Contracts and off-chain code are both Rust. Another language is used only where a front end truly needs it, which for now means the player page.

## Commits and pushes

- Never push or add a remote without an explicit instruction.
- By default, commit as the machine account `Chengxing-Alter-Ego` and open pull requests from its fork. Use the repository owner's identity only when the owner says so in that very request.
- Name the identity explicitly in every git and gh command. Do not rely on the globally active account. Check the author of the last commit before pushing.
- Approving and merging are done by a human, never by an agent.

## Toolchain

From the repository root, run `cargo +stable fetch --locked` once, then `RUSTUP_TOOLCHAIN=stable make check` for native and RISC-V linting, the release contract and offline CKB-VM tests. The target is `riscv64imac-unknown-none-elf` with `-C passes=lower-atomic`.

- Contract tests use ckb-testtool. Bitcoin-side fixtures come from real blocks.

## Design docs

Rules and test cases come from the design docs, written in Chinese:

- [docs/design.zh-CN.md](docs/design.zh-CN.md), 《矿池赛马 PoC 详细设计》 (detailed design): data structures, the rules for each transaction, the case tables. Rule IDs look like 建-1, 注-4, 归-3, 局-1, 结-9; case IDs look like R-50
- [The kit's design doc](https://github.com/EthanYuan/btc-ckb-kit/blob/main/docs/design.zh-CN.md), an excerpt of 《PoC 工作分解与共用设计》 (work breakdown and shared design): sections 4 and 5, how SPV is used and the commitment format

Not in any repository: 《矿池赛马 PoC 概要设计》 (outline design; the README covers the same ground) and 《PoC 交付物与仓库拆分》 (deliverables and repository split), with the module table for the race and the delivery paths in section 6. Their location on the owner's machine is in `AGENTS.local.md`, which is not committed. If you cannot read them, ask the owner.
