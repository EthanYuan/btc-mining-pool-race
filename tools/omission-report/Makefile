.PHONY: check example
check:
	cargo fmt --all -- --check
	cargo clippy --locked --offline --all-targets -- -D warnings
	cargo test --locked --offline
example:
	cargo run --locked --offline -- example "$(or $(OUT),report-example)"
