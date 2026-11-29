import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schemaPath = path.join(root, 'schema', 'framework.schema.json');
const dataPath = path.join(root, 'data', 'frameworks.json');

const [schemaText, dataText] = await Promise.all([
  readFile(schemaPath, 'utf8'),
  readFile(dataPath, 'utf8'),
]);

const failures = [];
let schema;
let dataset;

try {
  schema = JSON.parse(schemaText);
} catch (error) {
  failures.push(`schema/framework.schema.json is not valid JSON: ${error.message}`);
}

try {
  dataset = JSON.parse(dataText);
} catch (error) {
  failures.push(`data/frameworks.json is not valid JSON: ${error.message}`);
}

if (schema && dataset) {
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  if (!validate(dataset)) {
    for (const error of validate.errors ?? []) {
      failures.push(`schema ${error.instancePath || '/'} ${error.message}`);
    }
  }

  const expectedIds = new Set([
    'soc2-type2', 'soc2-type1', 'soc2', 'soc1', 'soc3', 'iso27001', 'iso27701',
    'iso27017', 'iso27018', 'iso42001', 'iso22301', 'iso9001', 'hipaa', 'hitrust',
    'gdpr', 'ccpa', 'pci', 'fedramp', 'txramp', 'stateramp', 'cmmc', 'irap', 'c5',
    'csa-star', 'ce-plus', 'ce', 'nist', 'dora', 'nis2', 'eu-ai-act', 'sox',
    'iso20000',
  ]);
  const frameworks = Array.isArray(dataset.frameworks) ? dataset.frameworks : [];
  const ids = new Set();
  const slugs = new Set();

  for (const framework of frameworks) {
    if (ids.has(framework.id)) failures.push(`duplicate framework id: ${framework.id}`);
    if (slugs.has(framework.slug)) failures.push(`duplicate framework slug: ${framework.slug}`);
    ids.add(framework.id);
    slugs.add(framework.slug);

    for (const relatedId of framework.related ?? []) {
      if (!frameworks.some((candidate) => candidate.id === relatedId)) {
        failures.push(`${framework.id} references unknown related framework ${relatedId}`);
      }
      if (relatedId === framework.id) {
        failures.push(`${framework.id} cannot relate to itself`);
      }
    }

    if (framework.published) {
      if (!(framework.sources ?? []).some((source) => source.primary === true)) {
        failures.push(`${framework.id} is published without a primary source`);
      }
      if (!framework.lastReviewedAt) {
        failures.push(`${framework.id} is published without lastReviewedAt`);
      }
    }

    const sourceUrls = new Set((framework.sources ?? []).map((source) => source.url));
    for (const deadline of framework.upcomingDeadlines ?? []) {
      if (!sourceUrls.has(deadline.source)) {
        failures.push(`${framework.id} deadline source is not included in sources: ${deadline.source}`);
      }
    }
    for (const change of framework.changelog ?? []) {
      if (!sourceUrls.has(change.source)) {
        failures.push(`${framework.id} changelog source is not included in sources: ${change.source}`);
      }
    }

    if (framework.needsReview !== (Object.keys(framework.fieldNeedsReview ?? {}).length > 0)) {
      failures.push(`${framework.id} needsReview must reflect fieldNeedsReview`);
    }
  }

  for (const id of expectedIds) {
    if (!ids.has(id)) failures.push(`missing required framework id: ${id}`);
  }
  for (const id of ids) {
    if (!expectedIds.has(id)) failures.push(`unexpected framework id: ${id}`);
  }
}

for (const [file, text] of [[schemaPath, schemaText], [dataPath, dataText]]) {
  if (text.includes('\u2014')) {
    failures.push(`${path.relative(root, file)} contains a Unicode em dash`);
  }
}

if (failures.length > 0) {
  console.error(`Framework validation failed with ${failures.length} error(s):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`Framework validation OK: ${dataset.frameworks.length} published framework records.`);
