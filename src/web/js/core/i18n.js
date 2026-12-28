// Idioma da interface. O texto em português é a própria chave: t('Sair') procura 'Sair' no dicionário do idioma
// (src/web/js/i18n/<idioma>.js) e, sem tradução, mostra o português. {nome} no texto é trocado por vars.nome.
// O idioma é escolhido ao abrir o app (Configurações > Idioma ou o idioma do aparelho); trocar recarrega a tela.
// scripts/test-i18n.js confere se todo t('...') do código tem tradução em cada dicionário.
import en from '../i18n/en.js';

const KEY = 'iptvkz.lang';
const DICTS = { en };
export const LANGS = [
  ['pt', 'Português'],
  ['en', 'English'],
];
const LOCALES = { pt: 'pt-BR', en: 'en-US' };
// TV box vendida no Brasil costuma vir com o sistema em inglês: o fuso do Brasil (ou de Portugal) mantém o português.
const PT_ZONE = /^(America\/(Sao_Paulo|Fortaleza|Recife|Bahia|Belem|Manaus|Cuiaba|Campo_Grande|Porto_Velho|Boa_Vista|Rio_Branco|Araguaina|Maceio|Santarem|Noronha|Eirunepe)|Brazil\/|Europe\/Lisbon|Atlantic\/(Azores|Madeira)|Africa\/(Luanda|Maputo))/;

function saved() {
  try { return localStorage.getItem(KEY); } catch (e) { return null; }
}

function zone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; }
}

export function deviceLang() {
  const list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
  const codes = [];
  for (let i = 0; i < list.length; i++) codes.push(String(list[i] || '').toLowerCase().split('-')[0]);
  if (codes.indexOf('pt') >= 0 || PT_ZONE.test(zone()) || !codes[0]) return 'pt';
  for (let i = 0; i < codes.length; i++) if (DICTS[codes[i]]) return codes[i];
  return 'en';
}

function pick() {
  const s = saved();
  if (s === 'pt' || DICTS[s]) return s;
  return deviceLang();
}

export const lang = pick();
const dict = DICTS[lang] || null;
try { document.documentElement.lang = LOCALES[lang]; } catch (e) {}

// 'auto' segue o aparelho
export const langSetting = () => {
  const s = saved();
  return s === 'pt' || DICTS[s] ? s : 'auto';
};

export function setLang(v) {
  try {
    if (v === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, v);
  } catch (e) {}
  location.reload();
}

// pt-BR, en-US...: para datas, horas e números (toLocaleString)
export const locale = () => LOCALES[lang];

function fill(s, vars) {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
}

export function t(s, vars) {
  return fill((dict && dict[s]) || s, vars);
}

// Textos que chegam prontos do servidor local (erros, avisos). Procura a frase inteira; depois, frase por frase.
// Chaves com {nome} servem de molde: 'Tempo esgotado ao baixar o guia de {host}' traduz com qualquer endereço.
let molds = null;
function mold(s) {
  if (!molds) {
    molds = [];
    for (const k in dict) {
      if (k.indexOf('{') < 0) continue;
      const names = [];
      const src = k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, (m, n) => { names.push(n); return '(.+?)'; });
      molds.push({ re: new RegExp('^' + src + '$'), names, k });
    }
  }
  for (let i = 0; i < molds.length; i++) {
    const m = molds[i].re.exec(s);
    if (!m) continue;
    const vars = {};
    molds[i].names.forEach((n, j) => { vars[n] = dict[m[j + 1]] || m[j + 1]; });
    return fill(dict[molds[i].k], vars);
  }
  return null;
}

function one(s) {
  return dict[s] || mold(s);
}

export function tr(msg) {
  if (!dict || msg == null) return msg;
  const s = String(msg);
  const whole = one(s.trim());
  if (whole) return whole;
  return s.replace(/[^.!?…]+[.!?…]*\s*/g, (part) => {
    const core = part.trim();
    const end = part.slice(part.replace(/\s+$/, '').length);
    return core ? (one(core) || core) + end : part;
  });
}

// Nomes de versão que vêm da lista ou do servidor ("Dublado", "Legendado · 4K", "Versão 2", "Inglês 4K").
const VERSION_WORDS = ['Dual áudio', 'Legendado', 'Dublado', 'Nacional', 'Versão', 'Português (BR)', 'Português', 'Inglês', 'Espanhol',
  'Francês', 'Alemão', 'Italiano', 'Japonês', 'Coreano'];
export function versionName(label) {
  if (!dict || !label) return label;
  let out = String(label);
  for (let i = 0; i < VERSION_WORDS.length; i++) {
    const w = VERSION_WORDS[i];
    if (out.indexOf(w) >= 0) out = out.split(w).join(t(w));
  }
  return out;
}
