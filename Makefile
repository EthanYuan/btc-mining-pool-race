.PHONY: setup check

RACE_FEE_CEILING_SHANNONS ?= 1000000
export RACE_FEE_CEILING_SHANNONS

setup:
	bash scripts/dependencies.sh
	cargo fetch --locked
	cargo fetch --locked --manifest-path tools/omission-report/Cargo.toml

check:
	cargo fmt --all -- --check
	cargo clippy --locked --offline --workspace --all-targets -- -D warnings
	python3 scripts/contracts.py --lint
	RACE_VM_CASES="$(CURDIR)/build/vm-cases" RACE_CONTRACT_ELF="$(CURDIR)/target/riscv64imac-unknown-none-elf/release/mining-pool-race" cargo test --locked --offline --workspace
	$(MAKE) -C tools/omission-report check
