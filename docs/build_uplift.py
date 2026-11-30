"""Build the public SDK uplift dashboard data from Hugging Face and GitHub."""

import json
import os
import re
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


HF = "https://huggingface.co"
GITHUB = "https://api.github.com/repos/loom-fun/loom-skills"
PRODUCTION = "loom-fun"
STAGING = "loom-fun-staging"
SDK = re.compile(r"\bv?(\d+\.\d+\.\d+)\b", re.I)
SDK_MILESTONE = re.compile(r"Uplift to SDK v(\d+\.\d+\.\d+)", re.I)
MODEL_REFERENCE = re.compile(r"(?<![\w.-])loom-fun(?:-staging)?/([\w.-]+)", re.I)


def pages(url, *, paginate=False, headers=None):
    while url:
        request_headers = {"User-Agent": "loom-dev-uplift", **(headers or {})}
        with urlopen(Request(url, headers=request_headers), timeout=30) as response:
            yield json.load(response)
            next_page = re.search(r'<([^>]+)>;\s*rel="next"', response.headers.get("Link", ""))
        url = next_page[1] if paginate and next_page else None


def models(org):
    params = urlencode([("author", org), ("limit", 100), ("expand", "sha"), ("expand", "siblings")])
    packages = {}
    for page in pages(f"{HF}/api/models?{params}", paginate=True):
        for model in page:
            files = {item["rfilename"] for item in model.get("siblings", [])}
            if "model.json" in files or (org == STAGING and "uplift.json" in files):
                packages[model["id"].split("/", 1)[1]] = (model["sha"], files)
    return packages


def matching_issues(known_slugs):
    token = os.environ.get("GITHUB_TOKEN")
    headers = {"Accept": "application/vnd.github+json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    releases = {}
    for page in pages(f"{GITHUB}/milestones?state=all&per_page=100", paginate=True, headers=headers):
        for milestone in page:
            sdk = SDK_MILESTONE.fullmatch(milestone["title"])
            if not sdk:
                continue
            issues = releases.setdefault(sdk[1], {})
            if not milestone["open_issues"]:
                continue
            url = f"{GITHUB}/issues?state=open&milestone={milestone['number']}&per_page=100"
            for issue_page in pages(url, paginate=True, headers=headers):
                for issue in issue_page:
                    if "pull_request" in issue or issue["state"] != "open":
                        continue
                    references = f"{issue['title']}\n{issue.get('body') or ''}"
                    slugs = {match.rstrip(".").lower() for match in MODEL_REFERENCE.findall(references)}
                    for slug in slugs & known_slugs:
                        issues.setdefault(slug, {})[issue["number"]] = issue["html_url"]
    return releases


def summarize_record(record, production_repo):
    candidate = SDK.fullmatch(record.get("candidate_sdk") or "")
    baseline = SDK.fullmatch(record.get("baseline_sdk") or "")
    if record.get("schema") != 1 or not candidate or not baseline or record.get("baseline_repo") != production_repo:
        raise ValueError(f"Invalid uplift record for {production_repo}")
    changes = {}
    for name, metric in record["metrics"].items():
        measurements = metric if isinstance(metric, list) else [metric]
        paired = [
            100 * (entry["new"] - entry["old"]) / entry["old"]
            for entry in measurements
            if isinstance(entry.get("old"), (int, float)) and entry["old"] > 0
            and isinstance(entry.get("new"), (int, float)) and entry["new"] >= 0
        ]
        changes[name] = [min(paired), max(paired)] if paired else None
    gates = list(record["gates"].values())
    # Missing and skipped runs do not count as passing. Keep their total visible.
    return candidate[1], {
        "baselineSdk": baseline[1],
        "metricChanges": changes,
        "oldPassing": sum(gate.get("old") == "pass" for gate in gates),
        "newPassing": sum(gate.get("new") == "pass" for gate in gates),
        "gateCount": len(gates),
    }


def build():
    production = models(PRODUCTION)
    staging = models(STAGING)
    releases = matching_issues({slug.lower() for slug in production})
    models_list = []
    for slug, package in sorted(production.items(), key=lambda item: item[0].lower()):
        reports = {}
        for org, source in [(STAGING, staging.get(slug)), (PRODUCTION, package)]:
            if source and "uplift.json" in source[1]:
                url = f"{HF}/{org}/{slug}/raw/{source[0]}/uplift.json"
                record = next(pages(url))
                sdk, result = summarize_record(record, f"{PRODUCTION}/{slug}")
                reports[sdk] = result  # The production report takes precedence after promotion.
                releases.setdefault(sdk, {})
                if org == STAGING:
                    result["stagingEvidenceOnly"] = record.get("candidate_available") is False
        files = staging.get(slug, (None, set()))[1]
        models_list.append({"slug": slug, "hasStaging": "model.json" in files, "reports": reports})
    return {"models": models_list, "releases": releases}


if __name__ == "__main__":
    output = Path(__file__).with_name("assets") / "uplift-data.json"
    output.write_text(json.dumps(build(), indent=2, sort_keys=True, allow_nan=False) + "\n", encoding="utf-8")
