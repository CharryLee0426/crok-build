"""Retry a completed CI or Release attempt only for unassigned GitHub-hosted Macs."""

import base64
import json
import os
from pathlib import Path
import re
import subprocess
import time
from urllib.parse import quote, urlencode


WORKFLOWS = {"CI": ".github/workflows/ci.yml", "Release": ".github/workflows/release.yml"}
BACKOFF_SECONDS = (60, 120, 240)  # indexed by the original run_attempt, including manual reruns
NO_RUNNER = "the job was not acquired by runner of type hosted"


def api(path, method="GET"):
    endpoint = f"repos/{os.environ['GITHUB_REPOSITORY']}/{path}"
    result = subprocess.check_output(["gh", "api", "--method", method, endpoint], text=True)
    return json.loads(result) if result.strip() else None


def unassigned_mac(job):
    # A general capacity notice can also appear on jobs that actually ran.
    # Never replay a build, test, signing or publishing step that started.
    if (job["conclusion"] not in ("cancelled", "failure", "timed_out")
            or job.get("runner_id") or job.get("runner_name") or job.get("steps")
            or not any(label.startswith("macos-") for label in job["labels"])):
        return False
    check_id = int(job["check_run_url"].rsplit("/", 1)[-1])
    annotations = api(f"check-runs/{check_id}/annotations?per_page=100")
    return any(a["annotation_level"] == "failure" and NO_RUNNER in a["message"].lower()
               for a in annotations)


def retry_targets(run):
    # rerun-failed-jobs also retries downstream jobs. Check the entire attempt
    # first so a second, unrelated failure never gets swept into a retry.
    data = api(f"actions/runs/{run['id']}/attempts/{run['run_attempt']}/jobs?per_page=100")
    if len(data["jobs"]) != data["total_count"]:
        return []
    targets = []
    for job in data["jobs"]:
        if job["conclusion"] == "success":
            continue
        if run["name"] == "Release" and job["conclusion"] == "skipped":
            continue  # e.g. Publish or the dependents of the Mac TUI
        if (run["name"] == "CI" and job["name"] == "All builds" and job["conclusion"] == "failure"
                and any(s["name"] == "Check every build passed" and s["conclusion"] == "failure"
                        for s in job["steps"])):
            continue
        if not unassigned_mac(job):
            return []
        targets.append(job["name"])
    return targets


def is_current(run):
    branch, sha = run["head_branch"], run["head_sha"]
    if run["event"] == "pull_request":
        # The workflow_run payload's pull_requests list can be empty.
        owner = os.environ["GITHUB_REPOSITORY"].split("/")[0]
        query = urlencode({"state": "open", "base": "main", "head": f"{owner}:{branch}"})
        return any(pr["head"]["sha"] == sha for pr in api(f"pulls?{query}"))
    return api("git/ref/heads/" + quote(branch, safe="/"))["object"]["sha"] == sha


def already_released(sha):
    # Reruns reuse a successful Plan job. Check its version again in case a
    # release was published while this run was building or waiting.
    data = api(f"contents/VERSION?ref={sha}")
    version = tuple(map(int, base64.b64decode(data["content"]).strip().split(b".")))
    for release in api("releases?per_page=100"):
        match = re.fullmatch(r"desktop-v(\d+)\.(\d+)\.(\d+)", release["tag_name"])
        if match and tuple(map(int, match.groups())) >= version:
            return True
    return False


def retry(event):
    run_id, attempt = int(event["id"]), int(event["run_attempt"])
    path = f"actions/runs/{run_id}"
    if not 1 <= attempt <= len(BACKOFF_SECONDS):
        return "Retry limit reached. Inspect the original run."

    def current_attempt():
        run = api(path)
        if (run["status"] == "completed" and run["run_attempt"] == attempt
                and run["conclusion"] in ("failure", "cancelled", "timed_out")
                and run["head_sha"] == event["head_sha"]
                and run["head_repository"]["full_name"] == os.environ["GITHUB_REPOSITORY"]
                and run["name"] in WORKFLOWS and run["path"] == WORKFLOWS[run["name"]]):
            return run
        return None

    run = current_attempt()
    if not run:
        return "Run is ineligible or another attempt has started."
    targets = retry_targets(run)
    if not targets:
        return "No isolated macOS runner allocation failure. See the original jobs."

    delay = BACKOFF_SECONDS[attempt - 1]
    print(f"Waiting {delay}s before retrying {len(targets)} unassigned Mac job(s).", flush=True)
    time.sleep(delay)
    if not is_current(run):
        return "The branch or pull request has moved or closed."
    if run["name"] == "Release" and already_released(run["head_sha"]):
        return "This version or a newer one already has a release."
    if not current_attempt():
        return "Another attempt has started."
    api(f"{path}/rerun-failed-jobs", method="POST")
    return f"Requested attempt {attempt + 1} for {', '.join(targets)} and downstream jobs."


if __name__ == "__main__":
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())["workflow_run"]
    message = retry(event)
    print(message)
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
        print(f"[Original run]({event['html_url']}) — {message}", file=summary)
