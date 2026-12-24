// Idioma das páginas que o servidor monta (cadastro da lista pelo celular) e das mensagens de erro que ele manda
// para essas páginas. Usa os mesmos dicionários da interface (src/web/js/i18n/<idioma>.js): a chave é o texto em
// português. A interface traduz sozinha as mensagens que recebe (tr() em src/web/js/core/i18n.js).
const fs = require('fs');
const path = require('path');

const WEB = process.env.IPTVKZ_WEB || path.join(__dirname, '..', 'web');
const SUPPORTED = ['en'];
const cache = {};

// O dicionário é um módulo do navegador ("export default { ... }"): lido como texto, sem depender de import.
function dict(lang) {
  if (lang === 'pt' || !SUPPORTED.includes(lang)) return null;
  if (cache[lang] === undefined) {
    try {
      const src = fs.readFileSync(path.join(WEB, 'js', 'i18n', `${lang}.js`), 'utf8');
      cache[lang] = new Function(src.replace(/^\s*export\s+default\s+/m, 'return '))(); // eslint-disable-line no-new-func
    } catch {
      cache[lang] = null;
    }
  }
  return cache[lang];
}

// Accept-Language do celular: português se pedir, senão o primeiro idioma com tradução, senão inglês.
function langOf(req) {
  const header = String((req && req.headers && req.headers['accept-language']) || '');
  const codes = header.split(',').map((p) => p.split(';')[0].trim().toLowerCase().split('-')[0]).filter(Boolean);
  if (!codes.length || codes.includes('pt')) return 'pt';
  return codes.find((c) => SUPPORTED.includes(c)) || 'en';
}

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m)) : s);

function t(lang, s, vars) {
  const d = dict(lang);
  return fill((d && d[s]) || s, vars);
}

const moldCache = {};
function molds(lang) {
  if (!moldCache[lang]) {
    const d = dict(lang) || {};
    moldCache[lang] = Object.keys(d).filter((k) => k.includes('{')).map((k) => {
      const names = [];
      const src = k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, (m, n) => { names.push(n); return '(.+?)'; });
      return { re: new RegExp('^' + src + '$'), names, k };
    });
  }
  return moldCache[lang];
}

// Mensagem pronta em português (erro do servidor): a frase inteira, um molde com {nome} ou frase por frase.
function tr(lang, msg) {
  const d = dict(lang);
  if (!d || msg == null) return msg;
  const one = (s) => {
    if (d[s]) return d[s];
    for (const m of molds(lang)) {
      const hit = m.re.exec(s);
      if (!hit) continue;
      const vars = {};
      m.names.forEach((n, i) => { vars[n] = d[hit[i + 1]] || hit[i + 1]; });
      return fill(d[m.k], vars);
    }
    return null;
  };
  const s = String(msg);
  return one(s.trim()) || s.replace(/[^.!?…]+[.!?…]*\s*/g, (part) => {
    const core = part.trim();
    return core ? (one(core) || core) + part.slice(part.replace(/\s+$/, '').length) : part;
  });
}

// Página HTML em português: troca cada frase conhecida que está entre marcações ou aspas (texto, atributos e textos
// do script da página). Frases mais longas primeiro, para uma não engolir pedaço de outra.
const pageCache = {};
function page(lang, html) {
  const d = dict(lang);
  if (!d) return html;
  if (!pageCache[lang]) {
    const keys = Object.keys(d).filter((k) => !k.includes('{') && k.length > 1).sort((a, b) => b.length - a.length);
    pageCache[lang] = new RegExp('([>"\'])(' + keys.map((k) => k.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')).join('|') + ')(?=[<"\'])', 'g');
  }
  return html.replace(pageCache[lang], (m, open, k) => open + d[k]).replace('<html lang="pt-BR">', `<html lang="${lang}">`);
}

module.exports = { langOf, t, tr, page, dict };
