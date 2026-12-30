#!/usr/bin/env bash
# Run as a dedicated observer. Keep the work directory outside the web root.
set -euo pipefail
: "${STATE_DIRECTORY:?}" "${RUNTIME_DIRECTORY:?}"
umask 077
cd "$(dirname "$0")"
run="$RUNTIME_DIRECTORY/run"
mkdir "$run"
if test -f "$STATE_DIRECTORY/transactions.json"; then
  cp "$STATE_DIRECTORY/transactions.json" "$run/"
fi
./node publish.mjs feed.testnet3.json "$run" ./race-omissions
reports=("$run"/run-*/public)
test "${#reports[@]}" = 1
./race-omissions replay "${reports[0]}/evidence.json" "$run/replay"
cmp "$run/replay/report.json" "${reports[0]}/report.json"
for file in ledger.json transactions.json; do
  cp "$run/$file" "$STATE_DIRECTORY/$file.new"
  mv -f "$STATE_DIRECTORY/$file.new" "$STATE_DIRECTORY/$file"
done
mv "${reports[0]}" "$RUNTIME_DIRECTORY/ready"
