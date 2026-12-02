"""Build the public SDK uplift dashboard data from Hugging Face and GitHub."""

import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


HF = "https://huggingface.co"
GITHUB = "https://api.github.com/repos/loom-fun/loom-skills"
OFFICIAL_RELEASES = "https://api.github.com/repos/ROCm/hrx-system/releases"
PRODUCTION = "loom-fun"
STAGING = "loom-fun-staging"
SDK = re.compile(r"\bv?(\d+\.\d+\.\d+)\b", re.I)
PIN = re.compile(r"v?(\d+\.\d+\.\d+(?:(?:a|b|rc|\.dev)\d+)?)", re.I)
README_PIN = re.compile(r"\bhrx-loom(?:\[[^\]\n]+\])?\s*==\s*" + PIN.pattern + r"(?![\w.+-])", re.I)
SDK_MILESTONE = re.compile(r"Uplift to SDK v(\d+\.\d+\.\d+)", re.I)
MODEL_REFERENCE = re.compile(r"(?<![\w.-])loom-fun(?:-staging)?/([\w.-]+)", re.I)


def open_source(url, headers=None):
    request_headers = {"User-Agent": "loom-dev-uplift", **(headers or {})}
    return urlopen(Request(url, headers=request_headers), timeout=30)


def pages(url, *, paginate=False, headers=None):
    while url:
        with open_source(url, headers) as response:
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


def github_headers():
    token = os.environ.get("GITHUB_TOKEN")
    headers = {"Accept": "application/vnd.github+json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def latest_sdk():
    stable = []
    for page in pages(f"{OFFICIAL_RELEASES}?per_page=100", paginate=True, headers=github_headers()):
        for release in page:
            version = SDK.fullmatch(release["tag_name"])
            is_loom = (release.get("name") or "").lower().startswith("loom ")
            if version and is_loom and not release["draft"] and not release["prerelease"]:
                stable.append((version[1], release["html_url"]))
    if not stable:
        raise ValueError("No stable official Loom SDK release found")
    version, url = max(stable, key=lambda item: tuple(map(int, item[0].split("."))))
    return {"version": version, "url": url}


def package_sdk(slug, package):
    revision, files = package
    base = f"{HF}/{PRODUCTION}/{slug}"
    for filename in ("llm_config.json", "catalog.json"):
        if filename in files:
            config = next(pages(f"{base}/raw/{revision}/{filename}"))
            pin = config.get("sdk")
            if not pin:
                # The Loom installer uses 0.1.0 for a legacy package config with no SDK section.
                version = "0.1.0"
            else:
                raw_version = pin.get("hrx_loom") if isinstance(pin, dict) else None
                match = PIN.fullmatch(raw_version or "") if isinstance(raw_version, str) else None
                version = match[1] if match else None
            return {"version": version, "url": f"{base}/blob/{revision}/{filename}"}

    if "README.md" in files:
        with open_source(f"{base}/raw/{revision}/README.md") as response:
            versions = set(README_PIN.findall(response.read().decode("utf-8")))
        if len(versions) == 1:
            return {"version": versions.pop(), "url": f"{base}/blob/{revision}/README.md"}
    return None


def matching_issues(known_slugs):
    headers = github_headers()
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


def metric_ranges(metrics):
    changes = {}
    for name, metric in metrics.items():
        measurements = metric if isinstance(metric, list) else [metric]
        paired = [
            100 * (entry["new"] - entry["old"]) / entry["old"]
            for entry in measurements
            if isinstance(entry.get("old"), (int, float)) and entry["old"] > 0
            and isinstance(entry.get("new"), (int, float)) and entry["new"] >= 0
        ]
        changes[name] = [min(paired), max(paired)] if paired else None
    return changes


def summarize_record(record, production_repo):
    candidate = SDK.fullmatch(record.get("candidate_sdk") or "")
    baseline = PIN.fullmatch(record.get("baseline_sdk") or "")
    if record.get("schema") != 1 or not candidate or not baseline or record.get("baseline_repo") != production_repo:
        raise ValueError(f"Invalid uplift record for {production_repo}")
    device_changes = {
        device: metric_ranges(result["metrics"])
        for device, result in (record.get("device_results") or {}).items()
    }
    if device_changes:
        changes = {}
        for metrics in device_changes.values():
            for name, span in metrics.items():
                previous = changes.setdefault(name, None)
                if span:
                    changes[name] = [min(previous[0], span[0]), max(previous[1], span[1])] if previous else span
    else:
        changes = metric_ranges(record["metrics"])
    gates = list(record["gates"].values())
    # Missing and skipped runs do not count as passing. Keep their total visible.
    return candidate[1], {
        "baselineSdk": baseline[1],
        "metricChanges": changes,
        "deviceMetricChanges": device_changes,
        "oldPassing": sum(gate.get("old") == "pass" for gate in gates),
        "newPassing": sum(gate.get("new") == "pass" for gate in gates),
        "gateCount": len(gates),
    }


def report_of(record, production_repo):
    """(sdk, summary) of an uplift record, or None for one the page cannot read: a record from a model the uplift
    could not plan (e.g. an image package, with no baseline SDK) must not stop the whole page from refreshing."""
    try:
        return summarize_record(record, production_repo)
    except (KeyError, TypeError, ValueError) as error:
        print(f"skipped the uplift record of {production_repo}: {error}", file=sys.stderr)
        return None


def is_llm_package(files):
    """The SDK uplift qualifies Loom LLM packages only (llm_config.json, or catalog.json for a catalog package);
    image packages are not uplifted and are not listed."""
    return "llm_config.json" in files or "catalog.json" in files


def build():
    production = models(PRODUCTION)
    staging = models(STAGING)
    releases = matching_issues({slug.lower() for slug in production})
    latest = latest_sdk()
    packages = sorted(((slug, package) for slug, package in production.items() if is_llm_package(package[1])),
                      key=lambda item: item[0].lower())
    with ThreadPoolExecutor(max_workers=8) as workers:
        sdk_pins = list(workers.map(lambda item: package_sdk(*item), packages))
    models_list = []
    for (slug, package), sdk_pin in zip(packages, sdk_pins, strict=True):
        reports = {}
        for org, source in [(STAGING, staging.get(slug)), (PRODUCTION, package)]:
            if source and "uplift.json" in source[1]:
                url = f"{HF}/{org}/{slug}/raw/{source[0]}/uplift.json"
                record = next(pages(url))
                summary = report_of(record, f"{PRODUCTION}/{slug}")
                if summary is None:
                    continue
                sdk, result = summary
                reports[sdk] = result  # The production report takes precedence after promotion.
                releases.setdefault(sdk, {})
                if org == STAGING:
                    result["stagingEvidenceOnly"] = record.get("candidate_available") is False
        files = staging.get(slug, (None, set()))[1]
        models_list.append({"slug": slug, "productionSdk": sdk_pin, "hasStaging": "model.json" in files, "reports": reports})
    return {"latestSdk": latest, "models": models_list, "releases": releases}


if __name__ == "__main__":
    output = Path(__file__).with_name("assets") / "uplift-data.json"
    output.write_text(json.dumps(build(), indent=2, sort_keys=True, allow_nan=False) + "\n", encoding="utf-8")
