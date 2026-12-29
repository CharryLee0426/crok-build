#!/bin/bash
# The checks that need no build: Crok's shell scripts (shellcheck), its Python (compiles, and
# the scripts' own unit tests), generated files that must match their sources, and the formatting
# of the Rust sources. `make check` and the CI job "Checks" both run this.
# Usage: .github/scripts/checks.sh (from anywhere in the checkout)
#
# It needs shellcheck, python3 (3.9 or later), git and the pinned Rust toolchain's cargo and
# rustfmt. Shell and Python under crates/ and third_party/ are left out: they are not this
# repository's to restyle. The format check covers every crate's Rust sources.
set -uo pipefail

cd "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)" || exit 1

failed=()
step() { # NAME COMMAND...
    local name="$1"
    shift
    printf '\n==> %s\n' "$name"
    if "$@"; then
        printf 'ok: %s\n' "$name"
    else
        printf 'FAILED: %s\n' "$name"
        failed+=("$name")
    fi
}

shell_scripts=()
python_files=()
while IFS= read -r file; do
    case "$file" in
        third_party/* | crates/* | */node_modules/*) continue ;;
        *.py) python_files+=("$file"); continue ;;
    esac
    [[ -f "$file" ]] || continue
    IFS= read -r first_line < "$file" 2>/dev/null || true
    case "$first_line" in
        '#!'*bash* | '#!'*/sh*) shell_scripts+=("$file") ;;
        '#!'*python*) python_files+=("$file") ;;
    esac
done < <(git ls-files)

# Warnings and errors only: notes and style remarks change from one shellcheck version to the next.
step "shellcheck (${#shell_scripts[@]} scripts)" shellcheck -x -S warning "${shell_scripts[@]}"

compile_python() {
    python3 - "$@" << 'PY'
import sys

bad = 0
for path in sys.argv[1:]:
    try:
        with open(path, encoding="utf-8") as f:
            compile(f.read(), path, "exec")
    except SyntaxError as err:
        bad += 1
        print(f"{path}:{err.lineno}: {err.msg}")
sys.exit(1 if bad else 0)
PY
}
step "Python compiles (${#python_files[@]} files)" compile_python "${python_files[@]}"

# A .gitignore rule does not untrack what was committed before it, and `git add -A` in a checkout
# without the rule commits whatever a test run left behind.
no_leftovers() {
    local found
    found="$(git ls-files | grep -E '(^|/)__pycache__/|\.py[co]$|(^|/)\.DS_Store$|(^|/)node_modules/' || true)"
    [[ -z "$found" ]] && return 0
    printf 'tracked, but a build or a test run made it: %s\n' $found
    return 1
}
step "no build leftovers are tracked" no_leftovers

# The scripts' own tests: no model, no network, no crok. Each runs on temp folders and local servers
# only, and leaves the checkout, ~/.crok and ~/.grok as they were.
export PYTHONDONTWRITEBYTECODE=1
step "eval runner tests" python3 evals/test_run.py
step "eval suites and smoke baseline tests" python3 evals/test_suites.py
# Every eval case fails as given and passes with its reference fix (python3 and git only).
step "eval cases against their reference fixes" python3 evals/run.py selftest
step "observability stack tests" python3 observability/agento11y/test_stack.py
step "LLM dashboard generator tests" python3 observability/grafana-llm/test_build_dashboards.py
step "LLM usage backfill tests" python3 observability/grafana-llm/test_backfill.py
step "release library and notes check tests" python3 release/test_release_lib.py
step "release notes assembly tests" python3 release/notes/test_assemble.py
step "release workflow plan and eval step tests" python3 .github/scripts/release/test_release_steps.py
step "macOS runner capacity retry tests" python3 .github/scripts/test_retry_macos.py
step "build cache tool tests" python3 bin/test_crok_build_cache.py
step "crok-test and crok-import-grok tests" python3 bin/test_bin_scripts.py
step "mock model server tests" python3 relay/scripts/test_mock_llm.py

step "desktop tutorial generator tests" python3 desktop/macOS/scripts/test_gen_tutorial.py
step "desktop tutorial matches the terminal's pages" python3 desktop/macOS/scripts/gen-tutorial.py --check
step "Windows desktop tutorial matches the terminal's pages" python3 desktop/windows/scripts/gen-tutorial.py --check
step "Windows desktop strings match the macOS app's" python3 desktop/windows/scripts/extract-l10n.py --check

# One thing kept in several places, compared from the sources: nothing here builds or runs the code.
step "desktop commands check tests" python3 desktop/macOS/scripts/test_check_commands.py
step "desktop commands follow the terminal's" python3 desktop/macOS/scripts/check-commands.py
step "document references check tests" python3 .github/scripts/test_check_doc_refs.py
step "documents and comments point at what exists" python3 .github/scripts/check-doc-refs.py
step "parity check tests" python3 .github/scripts/test_check_parity.py
step "web, relay, bridge, iOS and Android agree on what they share" python3 .github/scripts/check-parity.py

# rustfmt reads the sources only (no build, no network), and rust-toolchain.toml pins its version,
# so the answer is the same everywhere. The pinned toolchain's cargo is asked for through rustup, as
# the Makefile does: a cargo found first on PATH (Homebrew's, say) can be another version, which
# formats differently.
rust_format() {
    local cargo
    if cargo="$(rustup which cargo 2> /dev/null)" && [[ -n "$cargo" ]]; then
        PATH="$(dirname "$cargo"):$PATH" "$cargo" fmt --all -- --check
    else
        cargo fmt --all -- --check
    fi
}
step "Rust formatting (cargo fmt --all)" rust_format

printf '\n'
if ((${#failed[@]})); then
    printf 'Failed: %s\n' "${failed[@]}"
    exit 1
fi
printf 'All checks passed.\n'
