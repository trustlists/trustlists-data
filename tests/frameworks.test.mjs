import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const dataset = JSON.parse(
  await readFile(new URL('../data/frameworks.json', import.meta.url), 'utf8'),
);
const byId = new Map(dataset.frameworks.map((framework) => [framework.id, framework]));

const expectedIds = [
  'soc2-type2', 'soc2-type1', 'soc2', 'soc1', 'soc3', 'iso27001', 'iso27701',
  'iso27017', 'iso27018', 'iso42001', 'iso22301', 'iso9001', 'hipaa', 'hitrust',
  'gdpr', 'ccpa', 'pci', 'fedramp', 'txramp', 'stateramp', 'cmmc', 'irap', 'c5',
  'csa-star', 'ce-plus', 'ce', 'nist', 'dora', 'nis2', 'eu-ai-act', 'sox',
  'iso20000',
];

test('contains exactly the stable 32 framework IDs', () => {
  assert.deepEqual([...byId.keys()], expectedIds);
});

test('publishes every framework with primary evidence and review metadata', () => {
  for (const framework of dataset.frameworks) {
    assert.equal(framework.published, true, framework.id);
    assert.ok(framework.sources.some((source) => source.primary), framework.id);
    assert.equal(framework.lastReviewedAt, '2026-11-27', framework.id);
    assert.equal(framework.reviewedBy, 'trustlists research (agent-drafted)', framework.id);
  }
});

test('preserves normalization aliases required by the plan', () => {
  assert.ok(byId.get('ccpa').aliases.includes('CPRA'));
  assert.ok(byId.get('nist').aliases.includes('NIST'));
  assert.ok(byId.get('soc2').aliases.includes('SOC 2'));
  assert.ok(byId.get('sox').aliases.includes('SOX'));
  assert.ok(byId.get('iso20000').aliases.includes('ISO 20000'));
});

test('reflects owner-published changes current on the review date', () => {
  assert.equal(byId.get('stateramp').status, 'renamed');
  assert.equal(byId.get('stateramp').renamedTo, 'GovRAMP');
  assert.equal(byId.get('iso27017').currentVersion, 'ISO/IEC 27017:2026');
  assert.equal(byId.get('iso27018').currentVersion, 'ISO/IEC 27018:2025');
  assert.equal(byId.get('iso9001').currentVersion, 'ISO 9001:2026');
  assert.deepEqual(
    byId.get('iso9001').upcomingDeadlines.map(({ date }) => date),
    ['2029-09-30'],
  );
  assert.equal(byId.get('hitrust').currentVersion, 'HITRUST CSF v11.9.0');
  assert.equal(byId.get('c5').currentVersion, 'C5:2026');
  assert.equal(byId.get('cmmc').validity.termMonths, null);
  assert.deepEqual(
    byId.get('eu-ai-act').upcomingDeadlines.map(({ date }) => date),
    ['2027-12-02', '2028-08-02'],
  );
});
