// Visualização escolhida (Clássica, Streaming...). É por aparelho, como o modo TV: quem prefere Streaming na TV
// pode querer outra coisa no celular. Fica no localStorage e não vai para o servidor.
import { t } from './i18n.js';
const KEY = 'iptvkz.view';

export const VIEW_MODES = [
  { id: 'classic', label: t('Clássica'), icon: 'viewGrid' },
  { id: 'stream', label: t('Streaming'), icon: 'viewStream' },
];

// Celular (tela estreita, fora da TV): só a Clássica. A Streaming não funcionava bem em tela pequena.
const phone = () => !document.documentElement.classList.contains('tv-wide') && window.matchMedia('(max-width: 760px)').matches;

export function viewMode() {
  if (phone()) return 'classic';
  try {
    const v = localStorage.getItem(KEY);
    return VIEW_MODES.some((m) => m.id === v) ? v : 'classic';
  } catch {
    return 'classic';
  }
}

export function setViewMode(id) {
  if (id === viewMode()) return;
  try { localStorage.setItem(KEY, id); } catch {}
  applyViewMode();
  window.dispatchEvent(new Event('iptvkz:view'));
}

// Marca o <html> para o CSS (data-view="stream").
export function applyViewMode() {
  document.documentElement.dataset.view = viewMode();
}
