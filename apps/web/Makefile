.PHONY: check setup dev typecheck lint test build

check: typecheck lint test build

setup:
	npm ci

dev typecheck lint test build: | node_modules
	npm run $@

node_modules:
	@echo "Run 'make setup' first to install the player dependencies." >&2
	@exit 1
