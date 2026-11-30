import unittest
from unittest.mock import patch

from docs import build_uplift as uplift


class BuildUpliftTests(unittest.TestCase):
    def test_model_list_includes_packages_and_staging_evidence(self):
        listing = [{
            "id": f"loom-fun/{slug}",
            "sha": "abc123",
            "siblings": [{"rfilename": name} for name in files],
        } for slug, files in [
            ("Loom-model", ["model.json", "README.md"]),
            ("Evidence-only", ["uplift.json"]),
            ("Standalone-GGUF", ["model.gguf"]),
        ]]
        with patch.object(uplift, "pages", side_effect=lambda *args, **kwargs: iter([listing])):
            self.assertEqual(set(uplift.models(uplift.PRODUCTION)), {"Loom-model"})
            self.assertEqual(set(uplift.models(uplift.STAGING)), {"Loom-model", "Evidence-only"})

    def test_open_issue_links_require_exact_package_and_uplift_milestone(self):
        def fake_pages(url, **kwargs):
            if "/milestones?" in url:
                return iter([[{"number": 1, "title": "SDK 0.3.0 promotion: review findings", "open_issues": 1},
                              {"number": 2, "title": "Uplift to SDK v0.4.0", "open_issues": 4}]])
            self.assertIn("state=open&milestone=2", url)
            return iter([[
                {"number": 10, "state": "open", "title": "Loom model issue", "html_url": "issue/10",
                 "body": "https://huggingface.co/loom-fun-staging/Loom-model/blob/main/uplift.json"},
                {"number": 11, "state": "closed", "title": "loom-fun/Loom-model"},
                {"number": 12, "state": "open", "title": "loom-fun/Loom-model-extra", "html_url": "issue/12"},
                {"number": 13, "state": "open", "title": "loom-fun/Loom-model", "pull_request": {}},
            ]])

        with patch.object(uplift, "pages", side_effect=fake_pages):
            self.assertEqual(uplift.matching_issues({"loom-model"}), {"0.4.0": {"loom-model": {10: "issue/10"}}})

    def test_metrics_keep_compared_ranges_and_gates_count_only_explicit_passes(self):
        version, row = uplift.summarize_record({
            "schema": 1,
            "baseline_repo": "loom-fun/Loom-model",
            "baseline_sdk": "0.3.0",
            "candidate_sdk": "v0.4.0",
            "metrics": {
                "decode": {"old": 100, "new": 120},
                "prefill": [{"old": 500, "new": 450}, {"old": 500, "new": 600}],
                "streams4": {"old": 150, "new": None},
                "decode_2k": {"old": 100, "new": 120},
                "spec_acceptance": {"old": 10, "new": 50},
            },
            "gates": {
                "kernel_tests": {"old": "skip", "new": "pass"},
                "golden": {"old": "pass", "new": "pass"},
                "agent": {"old": "fail", "new": None},
            },
        }, "loom-fun/Loom-model")
        self.assertEqual(version, "0.4.0")
        self.assertEqual(row["metricChanges"], {
            "decode": [20, 20], "prefill": [-10, 20], "streams4": None,
            "decode_2k": [20, 20], "spec_acceptance": [400, 400],
        })
        self.assertEqual((row["newPassing"], row["oldPassing"], row["gateCount"]), (2, 1, 3))
