.PHONY: check
TARGET := riscv64imac-unknown-none-elf
BUILD_DIR := $(if $(CARGO_TARGET_DIR),$(CARGO_TARGET_DIR),target)
RACE_FEE_CEILING_SHANNONS ?= 1000000
export RACE_FEE_CEILING_SHANNONS

check:
	cargo fmt --all -- --check
	cargo clippy --locked --offline --workspace --all-targets -- -D warnings
	python3 scripts/contracts.py --lint
	RACE_VM_CASES="$(CURDIR)/build/vm-cases" RACE_CONTRACT_ELF="$$(realpath -- "$(BUILD_DIR)/$(TARGET)/release/mining-pool-race")" cargo test --locked --offline --workspace
	$(MAKE) -C tools/omission-report check
	node tools/race-operator/setup.mjs
	node --test tools/race-operator/*.test.mjs tools/race-npc/*.test.mjs
	npm test --prefix race-sdk
	node race-sdk/vm-check.mjs build/vm-cases
	$(MAKE) -C apps/web check
	python3 scripts/test-preflight.py

.PHONY: e2e
# Network smoke test only. The supplied profile has no Race contract or wallet.
e2e:
	mkdir -p build
	cargo run --release --locked --offline -p race-feed -- once config/feed.example.json build/chain-only.sqlite
	cargo run --release --locked --offline -p race-feed -- once config/feed.testnet3.example.json build/chain-only-testnet3.sqlite

.PHONY: setup setup-js preflight
setup-js:
	bash scripts/dependencies.sh
	npm ci --ignore-scripts --prefix build/ccc/packages/bitcoin
	npm run build --prefix build/ccc/packages/bitcoin
	npm ci --ignore-scripts --prefix race-sdk
	npm run build --prefix race-sdk
	npm ci --prefix apps/web

setup: setup-js
	cargo fetch --locked
	cargo fetch --locked --manifest-path tools/omission-report/Cargo.toml

.PHONY: check-config
check-config:
	cargo run --locked --offline -p race-feed -- check-config config/feed.example.json
	cargo run --locked --offline -p race-feed -- check-config config/feed.testnet3.example.json
	cargo run --locked --offline -p race-feed -- check-config config/feed.mainnet.example.json

preflight: check check-config
	python3 scripts/preflight.py
	python3 scripts/preflight.py --network testnet3
	python3 scripts/check-testnet3-record.py
