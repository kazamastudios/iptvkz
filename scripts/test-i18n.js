// Testes das traduções (npm test). Confere que todo texto do app passado por t('...') tem tradução
// em cada dicionário de src/web/js/i18n/, com os mesmos {nomes}, e que o servidor lê os dicionários.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DICTS = path.join(ROOT, 'src/web/js/i18n');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'i18n' && e.name !== 'vendor') walk(p, out); }
    else if (e.name.endsWith('.js') && e.name !== 'app.legacy.js') out.push(p);
  }
  return out;
}

// Chaves literais: t('...') no app e t(lang, '...') no servidor.
function keysOf(files) {
  const keys = new Map();
  const re = /(?<![\w.$])t\(\s*(?:lang\s*,\s*)?('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    let m;
    while ((m = re.exec(src))) {
      const k = JSON.parse(m[1][0] === '"' ? m[1] : '"' + m[1].slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"') + '"');
      if (!keys.has(k)) keys.set(k, path.relative(ROOT, f));
    }
  }
  return keys;
}

function loadDict(file) {
  const src = fs.readFileSync(file, 'utf8');
  return new Function(src.replace(/^\s*export\s+default\s+/m, 'return '))();
}

const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
const langs = fs.readdirSync(DICTS).filter((f) => f.endsWith('.js'));
const keys = keysOf([...walk(path.join(ROOT, 'src/web/js')), ...walk(path.join(ROOT, 'src/server'))]);

test('há dicionários e o código usa t()', () => {
  assert.ok(langs.includes('en.js'));
  assert.ok(keys.size > 500, `poucas chaves encontradas: ${keys.size}`);
});

for (const file of langs) {
  const dict = loadDict(path.join(DICTS, file));

  test(`${file}: todo texto do código tem tradução`, () => {
    const missing = [...keys].filter(([k]) => !(k in dict)).map(([k, f]) => `${f}: ${k}`);
    assert.deepStrictEqual(missing, []);
  });

  test(`${file}: traduções mantêm os mesmos {nomes} e não estão vazias`, () => {
    const bad = Object.entries(dict).filter(([k, v]) => typeof v !== 'string' || !v.trim() || vars(k) !== vars(v)).map(([k, v]) => `${k} => ${v}`);
    assert.deepStrictEqual(bad, []);
  });
}

test('servidor traduz pelo Accept-Language e mantém português por padrão', () => {
  const i18n = require('../src/server/i18n.js');
  const req = (al) => ({ headers: al == null ? {} : { 'accept-language': al } });
  assert.strictEqual(i18n.langOf(req()), 'pt');
  assert.strictEqual(i18n.langOf(req('pt-BR,pt;q=0.9')), 'pt');
  assert.strictEqual(i18n.langOf(req('en-US,en;q=0.9')), 'en');
  assert.strictEqual(i18n.langOf(req('de-DE')), 'en');
  const k = [...keys.keys()].find((x) => x.length > 8 && !/\{/.test(x));
  assert.strictEqual(i18n.t('pt', k), k);
  assert.notStrictEqual(i18n.t('en', k), undefined);
  assert.match(i18n.page('en', '<html lang="pt-BR"><body></body></html>'), /<html lang="en"/);
});
