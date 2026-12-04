#!/bin/bash
# Before the eval run's folder is uploaded as an artifact (transcripts, check output, kept for 30
# days and readable by anyone who can read the repository's Actions): fails, and deletes the folder,
# when any file in it holds the provider key the trials ran with.
#
#   .github/scripts/release/eval-artifact-check.sh RUN_DIR
# Environment: OPENROUTER_API_KEY (may be empty: then there is nothing to look for).
# The trials already keep the key from the agent's commands and from the checks (evals/run.py);
# this is the last look before the files leave the runner.
set -euo pipefail

run_dir="${1:?usage: eval-artifact-check.sh RUN_DIR}"
key="${OPENROUTER_API_KEY:-}"
if [[ -z "$key" || ! -d "$run_dir" ]]; then
    exit 0
fi
# The key goes to grep in a file, not on its command line (which other processes can read).
needle="$(mktemp)"
trap 'rm -f "$needle"' EXIT
printf '%s\n' "$key" >"$needle"
# -a: a transcript with stray bytes is searched like any other text.
if hits="$(grep -rlaF -f "$needle" -- "$run_dir")"; then
    count="$(wc -l <<<"$hits" | tr -d ' ')"
    rm -rf -- "$run_dir"
    echo "::error title=Provider key in the eval output::$count file(s) under $run_dir held the key the trials ran with. The folder was deleted and is not uploaded. Replace the CROK_EVAL_OPENROUTER_API_KEY secret with a new key."
    exit 1
fi
