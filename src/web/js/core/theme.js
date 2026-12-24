// Tema: cor de destaque, fundo e o jeito das capas (tamanho, cantos, o que aparece nelas). É por aparelho, como o visual (core/viewmode.js): fica no localStorage e não vai
// para o servidor. Tudo liberado para todos (core/premium.js: o app é grátis). O CSS dos temas está em css/app.css.
import { t } from './i18n.js';
import { hasPlus } from './premium.js';

const KEY = 'iptvkz.theme';

// color: amostra na tela de escolha (no Beta, o padrão "Vermelho" aparece âmbar, como o resto do Beta)
export const ACCENTS = [
  { id: 'red', label: t('Vermelho'), color: '#ff2a2a', free: true },
  { id: 'blue', label: t('Azul'), color: '#3d8bff' },
  { id: 'green', label: t('Verde'), color: '#22c55e' },
  { id: 'purple', label: t('Roxo'), color: '#a970ff' },
  { id: 'pink', label: t('Rosa'), color: '#ff4fa3' },
  { id: 'cyan', label: t('Ciano'), color: '#22d3ee' },
];

export const BACKGROUNDS = [
  { id: 'dark', label: t('Escuro'), color: '#08080b', card: '#1a1a25', free: true },
  { id: 'black', label: t('Preto'), color: '#000000', card: '#121219', note: t('Bom para telas OLED') },
  { id: 'graphite', label: t('Grafite'), color: '#1a1b21', card: '#282a33' },
  // claro: o conteúdo fica claro; menu lateral, player e abertura continuam escuros (css/app.css)
  { id: 'light', label: t('Claro'), color: '#f3f3f7', card: '#ffffff', ink: '#15151d' },
];

// Capas do seu jeito (css/app.css: html[data-psize], [data-pradius], [data-phide])
export const SIZES = [
  { id: 's', label: t('Pequena') },
  { id: 'm', label: t('Média'), free: true },
  { id: 'l', label: t('Grande') },
];
export const RADII = [
  { id: 'square', label: t('Retos') },
  { id: 'round', label: t('Arredondados'), free: true },
  { id: 'soft', label: t('Bem redondos') },
];
// o que aparece sobre a capa (e o nome embaixo): a pessoa esconde o que não quer ver
export const OVERLAYS = [
  { id: 'tags', label: t('Dublado e Legendado') },
  { id: 'rating', label: t('Nota') },
  { id: 'year', label: t('Ano') },
  { id: 'seen', label: t('Assistido e episódio') },
  { id: 'bar', label: t('Barra de progresso') },
  { id: 'name', label: t('Nome embaixo') },
];

const DEFAULT = { accent: 'red', bg: 'dark', size: 'm', radius: 'round', hide: [] };
const LISTS = { accent: ACCENTS, bg: BACKGROUNDS, size: SIZES, radius: RADII };
const valid = (list, id) => list.some((x) => x.id === id);
const cleanHide = (v) => (Array.isArray(v) ? OVERLAYS.map((o) => o.id).filter((id) => v.includes(id)) : []);
// grátis: o padrão de cada parte (em "hide", não esconder nada)
export const isFree = (part, id) => (part === 'hide' ? !cleanHide(id).length : LISTS[part].some((x) => x.id === id && x.free));

// O que a pessoa escolheu (mesmo que pago e sem IPTVKZ+)
export function savedTheme() {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) || '{}');
    const out = { hide: cleanHide(t.hide) };
    for (const [part, list] of Object.entries(LISTS)) out[part] = valid(list, t[part]) ? t[part] : DEFAULT[part];
    return out;
  } catch {
    return { ...DEFAULT };
  }
}

// O que vale na tela: o escolhido, com o pago trocado pelo padrão quando não há IPTVKZ+
export function theme() {
  const t = savedTheme();
  if (hasPlus()) return t;
  const out = {};
  for (const part of Object.keys(DEFAULT)) out[part] = isFree(part, t[part]) ? t[part] : DEFAULT[part];
  return out;
}

let shown = null; // tema em prévia (não salvo), ou null
export const isPreviewing = () => !!shown;
// o que está na tela agora: a prévia ou o que vale
export const currentTheme = () => shown || theme();

// Marca o <html> para o CSS. Sem o atributo, vale o padrão (vermelho; âmbar no Beta).
export function applyTheme(t = theme()) {
  const html = document.documentElement;
  if (t.accent === DEFAULT.accent) delete html.dataset.accent; else html.dataset.accent = t.accent;
  if (t.bg === DEFAULT.bg) delete html.dataset.bg; else html.dataset.bg = t.bg;
  if (t.size === DEFAULT.size) delete html.dataset.psize; else html.dataset.psize = t.size;
  if (t.radius === DEFAULT.radius) delete html.dataset.pradius; else html.dataset.pradius = t.radius;
  if (!t.hide.length) delete html.dataset.phide; else html.dataset.phide = t.hide.join(' ');
}

export function setTheme(part, id) {
  const t = { ...savedTheme(), [part]: id };
  try { localStorage.setItem(KEY, JSON.stringify(t)); } catch {}
  if (shown) { shown = { ...shown, [part]: id }; applyTheme(shown); } else applyTheme();
}

// Mostra um tema sem salvar (item pago sem IPTVKZ+). Volta ao sair de Configurações ou com endPreview().
export function previewTheme(part, id) {
  shown = { ...currentTheme(), [part]: id };
  applyTheme(shown);
}

export function endPreview() {
  if (!shown) return;
  shown = null;
  applyTheme();
}

window.addEventListener('hashchange', () => {
  if (shown && !location.hash.startsWith('#/settings')) endPreview();
});
// a compra (ou "Simular sem IPTVKZ+" no Beta) muda o que vale
window.addEventListener('iptvkz:plus', () => { shown = null; applyTheme(); });
