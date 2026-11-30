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
}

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
