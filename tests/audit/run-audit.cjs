// Runs one audit suite, or all of them, and keeps going after a failing suite
// so every result is produced. Exit code is non-zero if any suite failed.
// Usage: node audit/run-audit.cjs unit|dates|property|e2e|all
const { spawnSync } = require('child_process');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const bin = (name) => path.join(ROOT, 'node_modules', '.bin', name);
const ZONES = ['Asia/Kuala_Lumpur', 'UTC', 'America/Los_Angeles'];

const suites = {
  unit: [{ label: 'unit', tz: 'Asia/Kuala_Lumpur', cmd: bin('vitest'), args: ['run', 'audit/unit', '--exclude', 'audit/unit/dates.test.mjs'] }],
  dates: ZONES.map((tz) => ({ label: 'dates', tz, cmd: bin('vitest'), args: ['run', 'audit/unit/dates.test.mjs'] })),
  property: [{ label: 'property', tz: 'Asia/Kuala_Lumpur', cmd: bin('vitest'), args: ['run', 'audit/property'] }],
  e2e: [{ label: 'e2e', cmd: bin('playwright'), args: ['test'] }],
};
suites.all = [...suites.unit, ...suites.dates, ...suites.property, ...suites.e2e];

const which = process.argv[2] || 'all';
if (!suites[which]) { console.error('Unknown suite: ' + which); process.exit(2); }
let failed = [];
for (const s of suites[which]) {
  const env = { ...process.env, AUDIT_LABEL: s.label };
  if (s.tz) env.TZ = s.tz;
  if (!env.FC_RUNS) env.FC_RUNS = '1000';
  console.log(`\n=== ${s.label}${s.tz ? ' (TZ=' + s.tz + ')' : ''} ===`);
  const r = spawnSync(s.cmd, s.args, { cwd: ROOT, env, stdio: 'inherit' });
  if (r.status !== 0) failed.push(s.label + (s.tz ? ' ' + s.tz : ''));
}
console.log(failed.length ? `\nSuites with failures: ${failed.join(', ')}` : '\nAll suites passed.');
process.exit(failed.length ? 1 : 0);
