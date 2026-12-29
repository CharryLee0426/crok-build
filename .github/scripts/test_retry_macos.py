"""Offline tests for retry-macos.yml, including the two 2.4.0 failure patterns."""

import os
import unittest
from unittest.mock import patch

import retry_macos


def mac(name, check_id=11, **changes):
    job = dict(name=name, conclusion="cancelled", labels=["macos-26"], steps=[],
               runner_id=0, runner_name="", check_run_url=f"https://api.github.com/repos/a/b/check-runs/{check_id}")
    return {**job, **changes}


GATE = dict(name="All builds", conclusion="failure",
            steps=[dict(name="Check every build passed", conclusion="failure")])
FAILURE = dict(annotation_level="failure",
               message="The job was not acquired by Runner of type hosted even after multiple attempts")
NOTICE = dict(annotation_level="notice", message="Due to capacity constraints, jobs targeting macOS arm64 "
              "runners may experience longer queue times.")


class RetryTests(unittest.TestCase):
    def setUp(self):
        self.run_data = dict(id=42, run_attempt=1, status="completed", conclusion="failure",
                             name="CI", path=".github/workflows/ci.yml", event="push",
                             head_branch="main", head_sha="abc", head_repository={"full_name": "a/b"})
        self.jobs = [mac("iOS"), GATE]
        self.annotations = [NOTICE, FAILURE]
        self.posts = []
        self.releases = [{"tag_name": "desktop-v2.3.0"}]
        self.head = "abc"
        self.pulls = []
        self.total = None
        self.enter(patch.dict(os.environ, GITHUB_REPOSITORY="a/b"))
        self.enter(patch.object(retry_macos, "api", side_effect=self.api))
        self.sleep = self.enter(patch("time.sleep"))

    def enter(self, mock):
        self.addCleanup(mock.stop)
        return mock.start()

    def api(self, path, method="GET"):
        if method == "POST":
            self.posts.append(path)
        elif path == "actions/runs/42":
            return self.run_data.copy()
        elif path == f"actions/runs/42/attempts/{self.run_data['run_attempt']}/jobs?per_page=100":
            return dict(jobs=self.jobs, total_count=self.total or len(self.jobs))
        elif path in ("check-runs/11/annotations?per_page=100", "check-runs/12/annotations?per_page=100"):
            return self.annotations
        elif path == "git/ref/heads/main":
            return {"object": {"sha": self.head}}
        elif path == "pulls?state=open&base=main&head=a%3Acharlie%2Fdev":
            return self.pulls
        elif path == "contents/VERSION?ref=abc":
            return {"content": "Mi40LjAK"}  # 2.4.0
        elif path == "releases?per_page=100":
            return self.releases
        else:
            self.fail(path)

    def release(self):
        self.run_data.update(name="Release", path=".github/workflows/release.yml")
        self.jobs = [mac("iOS"), mac("Desktop (macOS 15 SDK)", 12, labels=["macos-15"]),
                     dict(name="Publish", conclusion="skipped")]

    def check(self, expected=False):
        self.posts.clear()
        retry_macos.retry(self.run_data.copy())
        self.assertEqual(self.posts, ["actions/runs/42/rerun-failed-jobs"] if expected else [])

    def test_ci_multiple_unassigned_macs_and_failed_gate_one_request(self):
        self.jobs += [mac("TUI"), mac("Desktop (macOS 26 SDK)", 12), dict(name="Android", conclusion="success")]
        self.check(True)

    def test_release_with_skipped_publish(self):
        self.release()
        self.check(True)

    def test_no_retry_after_current_or_newer_release(self):
        self.release()
        for tag in ("desktop-v2.4.0", "desktop-v2.10.0"):
            self.releases = [{"tag_name": tag}]
            self.check()

    def test_manual_cancellation_or_notice_alone(self):
        self.run_data["conclusion"] = "cancelled"
        for annotations in ([], [NOTICE], [NOTICE, dict(annotation_level="failure", message="Cancelled by user")]):
            self.annotations = annotations
            self.check()

    def test_requires_mac_and_no_evidence_of_execution(self):
        for changes in (dict(runner_id=10), dict(runner_name="hosted"), dict(steps=[{"name": "Build"}]),
                        dict(labels=["windows-latest"]), dict(labels=["ubuntu-latest"])):
            with self.subTest(changes=changes):
                self.jobs = [mac("TUI", **changes)]
                self.check()

    def test_other_failure_blocks_batch_even_if_a_mac_was_unassigned(self):
        self.release()
        for name in ("Evals", "Publish", "Desktop (Windows x64)"):
            self.jobs[-1] = mac(name, conclusion="failure", steps=[{"name": "Build"}])
            self.check()

    def test_aggregate_failure_alone_or_incomplete_response(self):
        self.total = 101
        self.check()
        self.total = None
        self.jobs = [GATE]
        self.check()

    def test_pr_must_still_be_open_at_the_same_head(self):
        self.run_data.update(head_branch="charlie/dev", event="pull_request")
        self.check()
        self.pulls = [{"head": {"sha": "new"}}]
        self.check()
        self.pulls = [{"head": {"sha": "abc"}}]
        self.check(True)

    def test_stale_branch_and_competing_manual_rerun(self):
        self.head = "new"
        self.check()
        self.head = "abc"
        self.sleep.side_effect = lambda _: self.run_data.update(run_attempt=2)
        self.check()

    def test_ignore_other_runs_and_forks(self):
        for change in (dict(status="in_progress"), dict(conclusion="success"), dict(status="waiting"),
                       dict(head_repository={"full_name": "fork/b"}), dict(path=".github/workflows/other.yml")):
            with patch.dict(self.run_data, change):
                self.check()
        self.sleep.assert_not_called()

    def test_delays_and_total_attempt_limit(self):
        for attempt, delay in enumerate((60, 120, 240), 1):
            self.run_data["run_attempt"] = attempt
            self.check(True)
            self.sleep.assert_called_with(delay)
        self.run_data["run_attempt"] = 4
        self.check()
        self.assertEqual(self.sleep.call_count, 3)


if __name__ == "__main__":
    unittest.main()
