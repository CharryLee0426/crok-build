#!/bin/bash
# The checks that need no build: the fork's shell scripts (shellcheck), its Python (compiles, and
# the scripts' own unit tests) and generated files that must match their sources. `make check` and
# the CI job "Checks" both run this. Usage: .github/scripts/checks.sh (from anywhere in the checkout)
#
# It needs shellcheck, python3 (3.9 or later) and git. Upstream's code (crates/, third_party/) is
# left out: it is not this fork's to restyle.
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

# The scripts' own tests: no model, no network, no crok.
export PYTHONDONTWRITEBYTECODE=1
step "eval runner tests" python3 evals/test_run.py
step "observability stack tests" python3 observability/agento11y/test_stack.py

step "desktop tutorial matches the terminal's pages" python3 desktop/macOS/scripts/gen-tutorial.py --check

printf '\n'
if ((${#failed[@]})); then
    printf 'Failed: %s\n' "${failed[@]}"
    exit 1
fi
printf 'All checks passed.\n'
