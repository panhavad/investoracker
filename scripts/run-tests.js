// Runs the test suite and saves the result in reports/ and in the README test summary.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';

const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);
const security = process.argv.includes('--security');
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const files = fs.readdirSync('test').filter((name) => name.endsWith('.test.js') && (!security || name.startsWith('security'))).map((name) => path.resolve('test', name));

const results = [];
const stream = run({ files, concurrency: true });
const collect = (ok) => (event) => {
  if (event.details?.type === 'suite' || event.name.endsWith('.test.js')) return;
  results.push({ file: path.basename(event.file || ''), name: event.name, ok, ms: event.details.duration_ms, error: ok ? '' : String(event.details.error?.cause?.message || event.details.error?.message || '') });
};
stream.on('test:pass', collect(true));
stream.on('test:fail', collect(false));
stream.compose(spec).pipe(process.stdout);
await new Promise((resolve) => stream.on('end', resolve));

let audit = null;
// Registries limit how often the audit may be called, so a refused call is repeated before giving up.
for (let attempt = 1; security && !audit && attempt <= 5; attempt++) {
  if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, 45_000));
  try {
    audit = JSON.parse(spawnSync('npm audit --json', { shell: true, encoding: 'utf8' }).stdout).metadata?.vulnerabilities ?? null;
  } catch {
    audit = null;
  }
}
const failed = results.filter((result) => !result.ok);
const auditFailed = Boolean(audit && audit.high + audit.critical > 0);
const when = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
const outcome = failed.length || auditFailed || !results.length ? 'FAILED' : security && !audit ? 'INCOMPLETE' : 'PASSED';
const areas = [...new Set(results.map((result) => result.file))].sort();
const auditLine = !security ? '' : audit ? `Dependency audit (npm audit, all packages): ${audit.critical} critical, ${audit.high} high, ${audit.moderate} moderate, ${audit.low} low.` : 'Dependency audit: could not be completed (npm registry not reachable).';

const lines = [
  `# ${security ? 'Security test' : 'Test'} report`, '',
  `- Result: **${outcome}**`, `- Version: ${version}`, `- Date: ${when}`, `- Node.js: ${process.version}`, `- Tests: ${results.length - failed.length} passed, ${failed.length} failed`,
  ...(auditLine ? [`- ${auditLine}`] : []), '',
  ...areas.flatMap((area) => [
    `## ${area}`, '', '| Test | Result | Time |', '| --- | --- | ---: |',
    ...results.filter((result) => result.file === area).map((result) => `| ${result.name.replaceAll('|', '\\|')} | ${result.ok ? 'Pass' : `**Fail**: ${result.error.split('\n')[0].replaceAll('|', '\\|')}`} | ${Math.round(result.ms)} ms |`), '',
  ]),
];
fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync(path.join('reports', security ? 'security-report.md' : 'test-report.md'), lines.join('\n'));

const history = path.join('reports', 'history.md');
if (!fs.existsSync(history)) fs.writeFileSync(history, '# Test history\n\n| Date | Version | Suite | Passed | Failed | Result |\n| --- | --- | --- | ---: | ---: | --- |\n');
fs.appendFileSync(history, `| ${when} | ${version} | ${security ? 'Security' : 'Full'} | ${results.length - failed.length} | ${failed.length} | ${outcome} |\n`);

const marker = security ? 'security-summary' : 'test-summary';
const readme = fs.existsSync('README.md') ? fs.readFileSync('README.md', 'utf8') : '';
const block = new RegExp(`(<!-- ${marker}:start -->)[\\s\\S]*?(<!-- ${marker}:end -->)`);
if (block.test(readme)) {
  const summary = security
    ? `Security suite: **${outcome}**, ${results.length - failed.length} of ${results.length} passed on ${when} (version ${version}). ${auditLine}`
    : [`Full suite: **${outcome}**, ${results.length - failed.length} of ${results.length} passed on ${when} (version ${version}).`, '', '| Area | Passed | Failed |', '| --- | ---: | ---: |',
      ...areas.map((area) => `| ${area} | ${results.filter((r) => r.file === area && r.ok).length} | ${results.filter((r) => r.file === area && !r.ok).length} |`)].join('\n');
  fs.writeFileSync('README.md', readme.replace(block, (_, start, end) => `${start}\n${summary}\n${end}`));
}
process.exitCode = outcome === 'PASSED' ? 0 : 1;
