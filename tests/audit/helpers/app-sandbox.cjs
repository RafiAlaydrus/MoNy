/* Loads MoNy's own functions into a Node sandbox for unit tests, WITHOUT
   changing the app.

   The app's ten js/ files are one browser script with DOM code at the top
   level, so they cannot be require()d. Every top-level `function name(...)`
   declaration is cut out of the source text (brace matching), together with a
   few single-line top-level constants, and evaluated in a vm context that also
   holds the money.js API. Function declarations run nothing when evaluated, so
   no DOM is touched; tests only call functions that do not need it.

   `settings` and `data` are plain objects in the context that a test can set. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const FILES = ['01-storage', '02-ui-core', '03-income-bills', '04-wallets', '05-spending',
  '06-home', '07-settings', '08-backup', '09-tabs-history', '10-lifecycle'].map(f => path.join(ROOT, 'js', f + '.js'));

function extractFunctions(src) {
  const out = [];
  const re = /^(async )?function ([A-Za-z0-9_$]+)\s*\(/gm;
  let m;
  while ((m = re.exec(src))) {
    let i = src.indexOf('{', m.index + m[0].length - 1);
    // skip the parameter list (default values may contain braces)
    let p = 0, j = m.index + m[0].length - 1;
    for (; j < src.length; j++) { if (src[j] === '(') p++; else if (src[j] === ')') { p--; if (p === 0) break; } }
    i = src.indexOf('{', j);
    let depth = 0, k = i;
    for (; k < src.length; k++) {
      const c = src[k];
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) break; }
    }
    out.push({ name: m[2], code: src.slice(m.index, k + 1) });
  }
  return out;
}

const CONSTS = ['PLAIN_NUMBER_RE', 'ZERO_DECIMAL_CURRENCIES', 'ISO_DATE_RE', 'MONTH_KEY_RE', 'PERIOD_AFTER_END',
  'SCHEMA_VERSION', 'DATE_PICK_LIMIT_DAYS', 'FALLBACK_CATEGORY', 'RESERVED_BY_APP'];

function extractConsts(src) {
  const out = [];
  for (const name of CONSTS) {
    const m = new RegExp(`^const ${name} = (.*);\\s*$`, 'm').exec(src);
    if (m) out.push(`var ${name} = ${m[1]};`);
  }
  return out;
}

function loadApp({ settings = {}, data = {} } = {}) {
  const money = require(path.join(ROOT, 'money.js'));
  const context = vm.createContext({
    console, Math, Number, String, JSON, Object, Array, Set, Map, RegExp, Intl, isNaN, isFinite,
    settings: { currency: 'RM', cycleEnabled: true, monthStartDay: 1, wallets: [], categories: { priority: ['Bills', 'Others'], secondChoice: ['Food / Drink', 'Others'] }, ...settings },
    data: { ...data },
    archive: {}, endlessArchive: [],
    DEFAULT_CATEGORIES: { priority: ['Bills', 'Subscription', 'Others'], secondChoice: ['Food / Drink', 'Transport', 'Others'] },
    ...money,
  });
  // Date is looked up live so a test's fake clock (vi.setSystemTime) reaches the app's code.
  Object.defineProperty(context, 'Date', { get: () => globalThis.Date, configurable: true });
  const sources = FILES.map(f => fs.readFileSync(f, 'utf8'));
  const consts = sources.flatMap(extractConsts);
  const fns = sources.flatMap(extractFunctions);
  vm.runInContext(consts.join('\n'), context, { filename: 'app-consts.js' });
  // Declared one by one so a single unparsable cut does not lose the rest.
  const failed = [];
  for (const f of fns) {
    try { vm.runInContext(f.code, context, { filename: `app-fn-${f.name}.js` }); }
    catch (e) { failed.push(f.name); }
  }
  context.__failed = failed;
  return context;
}

// A fake <input>: the functions under test only read `.value`.
const field = value => ({ value });

module.exports = { loadApp, field, ROOT };
