import io
import unittest
from unittest.mock import patch

from docs import build_uplift as uplift


class BuildUpliftTests(unittest.TestCase):
    def test_production_sdk_uses_head_config_or_catalog_and_preserves_prerelease(self):
        package = ("head-commit", {"llm_config.json", "catalog.json", "README.md"})
        with patch.object(uplift, "pages", return_value=iter([{"sdk": {"hrx_loom": "0.3.0rc1"}}])) as pages:
            source = uplift.package_sdk("model", package)
            pages.assert_called_once_with("https://huggingface.co/loom-fun/model/raw/head-commit/llm_config.json")
            self.assertEqual(source, {
                "version": "0.3.0rc1", "url": "https://huggingface.co/loom-fun/model/blob/head-commit/llm_config.json",
            })
        with patch.object(uplift, "pages", return_value=iter([{}])) as pages:
            source = uplift.package_sdk("model", ("head-commit", {"catalog.json"}))
            pages.assert_called_once_with("https://huggingface.co/loom-fun/model/raw/head-commit/catalog.json")
            self.assertEqual(source["version"], "0.1.0")

    def test_missing_config_uses_unambiguous_card_pin_and_never_guesses(self):
        package = ("head-commit", {"README.md"})
        with patch.object(uplift, "open_source", return_value=io.BytesIO(b'pipx install "hrx-loom[hf]==0.2.0"')):
            self.assertEqual(uplift.package_sdk("model", package), {
                "version": "0.2.0", "url": "https://huggingface.co/loom-fun/model/blob/head-commit/README.md",
            })
        with patch.object(uplift, "open_source", return_value=io.BytesIO(b"pipx install hrx-loom>=0.2.0")):
            self.assertIsNone(uplift.package_sdk("model", package))

    def test_latest_sdk_uses_highest_stable_official_loom_release(self):
        releases = [
            {"tag_name": tag, "name": name, "draft": draft, "prerelease": prerelease, "html_url": f"url/{tag}"}
            for tag, name, draft, prerelease in [
                ("v0.9.0", "Loom v0.9.0", False, False),
                ("v0.10.0", "Loom v0.10.0", False, False),
                ("v0.11.0rc1", "Loom v0.11.0rc1", False, True),
                ("v0.11.0", "Loom v0.11.0", True, False),
                ("v99.0.0", "Other project", False, False),
            ]
        ]
        with patch.object(uplift, "pages", return_value=iter([releases])):
            self.assertEqual(uplift.latest_sdk(), {"version": "0.10.0", "url": "url/v0.10.0"})

    def test_unreadable_record_is_skipped_not_fatal(self):
        # FLUX.2-klein's record: the uplift could not plan an image package, so it has no baseline SDK
        record = {"schema": 1, "candidate_sdk": "0.3.0", "baseline_sdk": None, "baseline_repo": "loom-fun/flux"}
        with patch("sys.stderr", new_callable=io.StringIO) as err:
            self.assertIsNone(uplift.report_of(record, "loom-fun/flux"))
        self.assertIn("loom-fun/flux", err.getvalue())

    def test_only_llm_packages_are_listed(self):
        self.assertTrue(uplift.is_llm_package({"model.json", "llm_config.json"}))
        self.assertTrue(uplift.is_llm_package({"model.json", "catalog.json"}))
        self.assertFalse(uplift.is_llm_package({"model.json", "model.json.lock"}))   # an image package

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
            "baseline_sdk": "0.3.0.dev1",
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
        self.assertEqual(row["baselineSdk"], "0.3.0.dev1")
        self.assertEqual(row["metricChanges"], {
            "decode": [20, 20], "prefill": [-10, 20], "streams4": None,
            "decode_2k": [20, 20], "spec_acceptance": [400, 400],
        })
        self.assertEqual(row["deviceMetricChanges"], {})
        self.assertEqual((row["newPassing"], row["oldPassing"], row["gateCount"]), (2, 1, 3))

    def test_aggregate_retains_gpu_evidence_and_combines_matching_metric_names(self):
        device_results = {
            "strix-halo": {
                "metrics": {"decode": {"old": 100, "new": 120}, "prefill_2k": {"old": 100, "new": None}},
                "gates": {"golden": {"old": "pass", "new": "pass"}},
            },
            "radeon-r9700": {
                "metrics": {"decode": {"old": 200, "new": 180}, "prefill_2k": {"old": 100, "new": 120}},
                "gates": {"golden": {"old": "pass", "new": "fail"}},
            },
        }
        record = {
            "schema": 1, "baseline_repo": "loom-fun/Loom-model", "baseline_sdk": "0.2.0", "candidate_sdk": "0.3.0",
            "device_results": device_results,
            **{section: {f"{device}/{name}": result for device, evidence in device_results.items()
                         for name, result in evidence[section].items()} for section in ("gates", "metrics")},
        }
        _, row = uplift.summarize_record(record, "loom-fun/Loom-model")
        self.assertEqual(row["metricChanges"], {"decode": [-10, 20], "prefill_2k": [20, 20]})
        self.assertEqual(row["deviceMetricChanges"], {
            "strix-halo": {"decode": [20, 20], "prefill_2k": None},
            "radeon-r9700": {"decode": [-10, -10], "prefill_2k": [20, 20]},
        })
        self.assertEqual((row["newPassing"], row["oldPassing"], row["gateCount"]), (1, 2, 2))
