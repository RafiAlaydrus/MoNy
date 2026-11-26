/* Runs every test file, one after another, and prints one line per file.
   node run-all.js            everything
   node run-all.js export     only files whose name contains "export"
   Exit code is 0 only if every file passed. */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const filter = process.argv.slice(2);
const files = fs.readdirSync(__dirname)
  .filter(f => f.endsWith('.test.js'))
  .filter(f => !filter.length || filter.some(x => f.includes(x)))
  .sort();

// Some files are run a second time with an option: the upgrade test once
// without a service worker, and once with one (the real update path).
const VARIANTS = { 'upgrade-from-old-version.test.js': [[], ['--sw']] };
const jobs = files.flatMap(file => (VARIANTS[file] || [[]]).map(args => ({ file, args })));

let failed = 0;
const started = Date.now();
for (const { file, args } of jobs) {
  const t0 = Date.now();
  const run = spawnSync(process.execPath, [path.join(__dirname, file), ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = (run.stdout || '') + (run.stderr || '');
  const summary = out.split('\n').map(l => l.trim()).filter(l => /pass|passed|RESULT|TOTAL/i.test(l)).slice(-1)[0] || '(no summary line)';
  const ok = run.status === 0;
  if (!ok) failed++;
  console.log(`${ok ? ' ok ' : 'FAIL'}  ${(file + (args.length ? ' ' + args.join(' ') : '')).padEnd(48)} ${((Date.now() - t0) / 1000).toFixed(0).padStart(3)}s  ${summary}`);
  if (!ok) console.log(out.split('\n').filter(l => /^FAIL|FAILED|DATA CHANGED|Error|^\s{2}\S/.test(l)).slice(0, 15).map(l => '      ' + l).join('\n'));
}
console.log(`\n${jobs.length - failed} of ${jobs.length} test runs passed in ${((Date.now() - started) / 1000).toFixed(0)}s`);
process.exit(failed ? 1 : 0);
