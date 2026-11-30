const releaseSelect = document.getElementById('release');
const modelRows = document.getElementById('models');
const status = document.getElementById('status');
const collator = new Intl.Collator('en', { numeric: true });
const percentage = new Intl.NumberFormat('en', { maximumFractionDigits: 1, minimumFractionDigits: 1, signDisplay: 'exceptZero' });
const metricLabels = {
  decode: 'Decode',
  decode_2k: 'Decode (2k context)',
  decode_32k: 'Decode (32k context)',
  streams4: '4 streams',
  streams4_drafted: '4 streams (drafting on)',
  spec_acceptance: 'Speculative acceptance',
};
const deviceLabels = { 'strix-halo': 'Strix Halo', 'radeon-r9700': 'Radeon R9700' };

function metricLabel(name) {
  const prefill = name.match(/^prefill_(\d+k)$/);
  return metricLabels[name] || (prefill ? `Prefill (${prefill[1]})` : name.replaceAll('_', ' '));
}

function formatChange(value) {
  return `${percentage.format(value)}%`;
}

function metricList(metrics) {
  const list = document.createElement('dl');
  for (const [metric, range] of Object.entries(metrics)) {
    const name = document.createElement('dt');
    const value = document.createElement('dd');
    name.textContent = metricLabel(metric);
    value.textContent = 'No paired measurements';
    if (range) {
      const [min, max] = range.map(formatChange);
      value.textContent = min === max ? min : `${min} to ${max}`;
    }
    list.append(name, value);
  }
  return list;
}

function appendMetricGroup(details, label, metrics) {
  const heading = document.createElement('h3');
  heading.textContent = label;
  details.append(heading);
  if (Object.keys(metrics).length) details.append(metricList(metrics));
  else breakdown(details, 'No paired measurements');
}

function renderMetrics(cell, report) {
  const metrics = Object.entries(report.metricChanges);
  const devices = Object.entries(report.deviceMetricChanges || {});
  const paired = metrics.filter(([, range]) => range);
  if (paired.length) {
    for (const [label, index, extreme] of [['Best', 1, Math.max], ['Worst', 0, Math.min]]) {
      const change = extreme(...paired.map(([, range]) => range[index]));
      const names = paired.filter(([, range]) => range[index] === change).map(([name]) => metricLabel(name));
      const summary = document.createElement('p');
      summary.textContent = `${label} ${formatChange(change)} · ${names.join(', ')}`;
      cell.append(summary);
    }
  }
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = `All metrics vs ${report.baselineSdk}`;
  details.append(summary);
  if (devices.length) {
    appendMetricGroup(details, 'Across GPUs', report.metricChanges);
    for (const [device, changes] of devices) {
      appendMetricGroup(details, deviceLabels[device] || device, changes);
    }
  } else if (metrics.length) {
    details.append(metricList(report.metricChanges));
  }
  if (metrics.length || devices.length) cell.append(details);
  if (!cell.childNodes.length) cell.textContent = '—';
}

function link(url, label) {
  const anchor = document.createElement('a');
  anchor.className = 'u';
  anchor.href = url;
  anchor.textContent = label;
  return anchor;
}

function breakdown(cell, text) {
  const detail = document.createElement('small');
  detail.textContent = text;
  cell.append(detail);
}

function addIndicator(cell, hasIssue, current, latest) {
  if (!hasIssue && (!current || current !== latest)) return;
  const icon = document.createElement('span');
  icon.className = hasIssue ? 'bad' : 'ok';
  icon.textContent = hasIssue ? '✗' : '✓';
  icon.title = hasIssue ? 'Open uplift issue' : 'On the latest stable SDK';
  icon.setAttribute('role', 'img');
  icon.setAttribute('aria-label', icon.title);
  cell.append(icon);
}

function render(data) {
  const sdk = releaseSelect.value;
  const releaseIssues = data.releases[sdk] || {};
  const measured = data.models.filter(model => model.reports[sdk]);
  const snapshot = document.createDocumentFragment();
  for (const model of data.models) {
    const report = model.reports[sdk];
    const row = document.createElement('tr');
    const issueLinks = Object.entries(releaseIssues[model.slug.toLowerCase()] || {});
    const indicator = row.insertCell();
    indicator.className = 'uplift-indicator';
    addIndicator(indicator, issueLinks.length > 0, model.productionSdk?.version, data.latestSdk.version);
    const name = document.createElement('th');
    name.scope = 'row';
    const slug = encodeURIComponent(model.slug);
    name.append(link(`https://huggingface.co/loom-fun/${slug}`, model.slug));
    row.append(name);

    const productionSdk = row.insertCell();
    if (model.productionSdk?.version) {
      productionSdk.append(link(model.productionSdk.url, model.productionSdk.version));
    } else {
      productionSdk.textContent = 'Unknown';
    }
    const staging = row.insertCell();
    const issues = row.insertCell();
    if (issueLinks.length) {
      const stagingUrl = `https://huggingface.co/loom-fun-staging/${slug}`;
      if (report?.stagingEvidenceOnly) staging.append(link(`${stagingUrl}/blob/main/uplift.json`, 'View evidence'));
      else if (model.hasStaging) staging.append(link(stagingUrl, 'View staging'));
    }
    for (const [number, url] of issueLinks) {
      if (issues.childNodes.length) issues.append(', ');
      issues.append(link(url, `#${number}`));
    }
    for (const cell of [staging, issues]) {
      if (!cell.childNodes.length) cell.textContent = '—';
    }

    const performance = row.insertCell();
    const gates = row.insertCell();
    performance.className = 'uplift-changes';
    gates.className = 'num';
    gates.textContent = '—';
    if (report) renderMetrics(performance, report);
    else performance.textContent = '—';
    if (report?.gateCount) {
      gates.textContent = `${report.newPassing} / ${report.oldPassing}`;
      breakdown(gates, `${report.gateCount} gates · vs ${report.baselineSdk}`);
    }
    snapshot.append(row);
  }
  modelRows.replaceChildren(snapshot);
  const modelCount = `${data.models.length} production models`;
  status.textContent = measured.length
    ? `${modelCount} · ${measured.length} with qualification records for SDK ${sdk}`
    : `${modelCount} · Qualification records pending${sdk ? ` for SDK ${sdk}` : ''}`;
}

async function load() {
  const response = await fetch('assets/uplift-data.json');
  if (!response.ok) throw new Error(`Dashboard data returned ${response.status}`);
  const data = await response.json();
  const latest = document.getElementById('latest-sdk');
  latest.append('Latest stable SDK ', link(data.latestSdk.url, data.latestSdk.version));
  latest.hidden = false;
  const releases = Object.keys(data.releases).sort((left, right) => collator.compare(right, left));
  const requestedRelease = new URLSearchParams(location.search).get('sdk');
  for (const release of releases) releaseSelect.add(new Option(release, release));
  if (releases.includes(requestedRelease)) releaseSelect.value = requestedRelease;
  releaseSelect.addEventListener('change', () => {
    const url = new URL(location.href);
    url.searchParams.set('sdk', releaseSelect.value);
    history.replaceState(null, '', url);
    render(data);
  });
  document.getElementById('release-control').hidden = !releases.length;
  document.getElementById('model-table').hidden = false;
  document.getElementById('method').hidden = false;
  render(data);
}

load().catch(error => {
  console.error(error);
  status.textContent = 'Could not load the SDK uplift data. Reload the page to try again.';
});
