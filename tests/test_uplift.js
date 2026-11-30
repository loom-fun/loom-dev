const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Element {
  constructor(tag) {
    this.tag = tag;
    this.childNodes = [];
    this.textContent = '';
  }

  append(...children) {
    this.childNodes.push(...children);
  }

  setAttribute(name, value) {
    this[name] = value;
  }
}

test('open issues override current SDK checks and older or unknown SDKs stay blank', () => {
  const source = fs.readFileSync(path.join(__dirname, '../docs/assets/uplift.js'), 'utf8');
  const document = { getElementById: () => ({}), createElement: tag => new Element(tag) };
  const context = vm.createContext({ document, fetch: () => new Promise(() => {}) });
  vm.runInContext(source, context);
  for (const [issue, current, symbol] of [
    [true, '0.3.0', '✗'], [true, '0.2.0', '✗'], [false, '0.3.0', '✓'],
    [false, '0.2.0', ''], [false, undefined, ''],
  ]) {
    const cell = new Element('td');
    context.addIndicator(cell, issue, current, '0.3.0');
    assert.equal(cell.childNodes.map(icon => icon.textContent).join(''), symbol);
    if (symbol) assert.ok(cell.childNodes[0]['aria-label']);
  }
});

test('metric rows show named extrema, ties, repeated ranges, and missing pairs', () => {
  const source = fs.readFileSync(path.join(__dirname, '../docs/assets/uplift.js'), 'utf8');
  const cell = new Element('td');
  const report = {
    baselineSdk: '0.3.0',
    metricChanges: { decode: [20, 20], decode_2k: [20, 20], prefill_1k: [-10, 20], streams4: null },
  };
  const document = { getElementById: () => ({}), createElement: tag => new Element(tag) };
  const fetch = () => new Promise(() => {});
  vm.runInNewContext(`${source}\nrenderMetrics(cell, report);`, { cell, report, document, fetch });
  const [best, worst, details] = cell.childNodes;
  assert.equal(best.textContent, 'Best +20.0% · Decode, Decode (2k context), Prefill (1k)');
  assert.equal(worst.textContent, 'Worst -10.0% · Prefill (1k)');
  assert.equal(details.tag, 'details');
  const [summary, list] = details.childNodes;
  assert.equal(summary.textContent, 'All metrics vs 0.3.0');
  assert.deepEqual(list.childNodes.map(node => node.textContent), [
    'Decode', '+20.0%', 'Decode (2k context)', '+20.0%',
    'Prefill (1k)', '-10.0% to +20.0%', '4 streams', 'No paired measurements',
  ]);
});

test('aggregate rows show cross-GPU ranges and labeled per-GPU metric details', () => {
  const source = fs.readFileSync(path.join(__dirname, '../docs/assets/uplift.js'), 'utf8');
  const cell = new Element('td');
  const report = {
    baselineSdk: '0.2.0',
    metricChanges: { decode: [-10, 20], prefill_2k: [5, 5] },
    deviceMetricChanges: {
      'strix-halo': { decode: [20, 20], prefill_2k: null },
      'radeon-r9700': { decode: [-10, -10], prefill_2k: [5, 5] },
    },
  };
  const document = { getElementById: () => ({}), createElement: tag => new Element(tag) };
  const fetch = () => new Promise(() => {});
  vm.runInNewContext(`${source}\nrenderMetrics(cell, report);`, { cell, report, document, fetch });
  const [best, worst, details] = cell.childNodes;
  assert.equal(best.textContent, 'Best +20.0% · Decode');
  assert.equal(worst.textContent, 'Worst -10.0% · Decode');
  const [, combined, combinedMetrics, strix, strixMetrics, radeon, radeonMetrics] = details.childNodes;
  assert.deepEqual([combined, strix, radeon].map(heading => [heading.tag, heading.textContent]), [
    ['h3', 'Across GPUs'], ['h3', 'Strix Halo'], ['h3', 'Radeon R9700'],
  ]);
  assert.deepEqual([combinedMetrics, strixMetrics, radeonMetrics].map(list => list.childNodes.map(node => node.textContent)), [
    ['Decode', '-10.0% to +20.0%', 'Prefill (2k)', '+5.0%'],
    ['Decode', '+20.0%', 'Prefill (2k)', 'No paired measurements'],
    ['Decode', '-10.0%', 'Prefill (2k)', '+5.0%'],
  ]);
});
