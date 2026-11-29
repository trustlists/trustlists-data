import { createHash } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snapshotsDir = path.join(root, 'monitor', 'snapshots');
const payloadPath = path.join(root, 'monitor', 'issue-payload.json');
const checkOnly = process.argv.includes('--check');
const dataset = JSON.parse(await readFile(path.join(root, 'data', 'frameworks.json'), 'utf8'));

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function normalizeText(html) {
  return decodeEntities(html)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function snapshotName(frameworkId, url) {
  const hash = createHash('sha256').update(url).digest('hex').slice(0, 12);
  return `${frameworkId}-${hash}.json`;
}

function excerpt(text, firstDifference, radius = 350) {
  const start = Math.max(0, firstDifference - radius);
  const end = Math.min(text.length, firstDifference + radius);
  return text.slice(start, end);
}

function firstDifference(before, after) {
  const limit = Math.min(before.length, after.length);
  for (let index = 0; index < limit; index += 1) {
    if (before[index] !== after[index]) return index;
  }
  return limit;
}

await mkdir(snapshotsDir, { recursive: true });
await unlink(payloadPath).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
});
const changes = [];
let fetched = 0;
let baselined = 0;

for (const framework of dataset.frameworks) {
  for (const target of framework.monitor) {
    const response = await fetch(target.url, {
      headers: {
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1',
        'User-Agent': 'trustlists-framework-monitor/1.0 (+https://github.com/trustlists/trustlists-data)',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      throw new Error(`Failed to fetch ${framework.id} ${target.url}: HTTP ${response.status}`);
    }

    fetched += 1;
    const normalized = normalizeText(await response.text());
    if (!normalized) throw new Error(`Normalized response is empty for ${framework.id} ${target.url}`);

    const file = path.join(snapshotsDir, snapshotName(framework.id, target.url));
    let previous = null;
    try {
      previous = JSON.parse(await readFile(file, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }

    const current = {
      frameworkId: framework.id,
      url: target.url,
      type: target.type,
      fetchedAt: new Date().toISOString(),
      sha256: createHash('sha256').update(normalized).digest('hex'),
      text: normalized,
    };

    if (!previous) {
      baselined += 1;
    } else if (previous.sha256 !== current.sha256) {
      const difference = firstDifference(previous.text, current.text);
      changes.push({
        frameworkId: framework.id,
        url: target.url,
        beforeSha256: previous.sha256,
        afterSha256: current.sha256,
        beforeExcerpt: excerpt(previous.text, difference),
        afterExcerpt: excerpt(current.text, difference),
      });
    }

    if (!checkOnly) await writeFile(file, `${JSON.stringify(current, null, 2)}\n`);
  }
}

if (changes.length > 0) {
  const body = [
    'Official framework monitor detected normalized text changes.',
    '',
    ...changes.flatMap((change) => [
      `## ${change.frameworkId}`,
      `URL: ${change.url}`,
      `Before SHA-256: \`${change.beforeSha256}\``,
      `After SHA-256: \`${change.afterSha256}\``,
      '',
      'Before excerpt:',
      '```text',
      change.beforeExcerpt,
      '```',
      '',
      'After excerpt:',
      '```text',
      change.afterExcerpt,
      '```',
      '',
    ]),
    'Triage required: verify the owner source, update the framework record if needed, and retain source evidence.',
  ].join('\n');
  const payload = {
    title: `[framework-monitor] ${changes.length} official source change${changes.length === 1 ? '' : 's'} detected`,
    labels: ['triage', 'framework-monitor'],
    body,
    changes,
  };
  await writeFile(payloadPath, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`Detected ${changes.length} change(s); wrote ${path.relative(root, payloadPath)}.`);
} else {
  console.log(`Framework monitor OK: fetched ${fetched}, baselined ${baselined}, changed 0.`);
}
