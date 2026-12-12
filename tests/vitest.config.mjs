// Vitest runs only the audit's unit and property tests. The older tests in this
// folder are plain node scripts run by run-all.js and are not Vitest files.
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['audit/unit/**/*.test.{js,mjs,cjs}', 'audit/property/**/*.test.{js,mjs,cjs}'],
    testTimeout: 120000,
    reporters: ['default', 'json'],
    outputFile: { json: 'audit/results/vitest-' + (process.env.AUDIT_LABEL ? process.env.AUDIT_LABEL + '-' : '') + (process.env.TZ || 'local').replace(/\//g, '_') + '.json' },
  },
});
