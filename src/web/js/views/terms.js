// Termos de uso: aceite obrigatório na primeira vez (e quando a versão dos termos mudar).
import { t, locale } from '../core/i18n.js';
import { h, ico, modal, toast, SITE, openSite } from '../core/util.js';
import { S, setSetting, saveNow } from '../core/store.js';
import { focusEl, normKey, TV } from '../tv/tv.js';

export const TERMS_VERSION = 4;

// Termos e política completos no site. Na TV não há navegador à mão: mostra só o endereço para ler no celular.
function siteLinks() {
  const style = { margin: '0 0 4px', fontSize: '13px' };
  if (TV.on) return h('p.muted', { style }, t('Termos e política de privacidade completos em {SITE}', { SITE }));
  // pelo openSite: no celular Android o link comum não abria nada (o WebView do app não sai para fora)
  const link = (page, label) => h('a', {
    href: `https://${SITE}/${page}`, target: '_blank', rel: 'noopener',
    onclick: (e) => { e.preventDefault(); if (!openSite(`https://${SITE}/${page}`)) toast(t('Abra no navegador: {SITE}/{page}', { SITE, page }), 'info', 6000); },
  }, label);
  return h('p.muted', { style }, t('Versão completa no site: '), link('termos.html', t('Termos de uso')), ' · ', link('privacidade.html', t('Política de privacidade')));
}

let cache = null;
async function termsText() {
  if (!cache) {
    const res = await fetch('/termos.txt', { cache: 'no-cache' });
    cache = (await res.text()).replace(/^﻿/, '');
  }
  return cache;
}

// Títulos ("1. O QUE É...") viram <h4>; o resto, parágrafos.
// onEnd: chamado com ↓ no fim do texto (leva ao "Li e aceito", não ao "Recusar", que fica mais perto)
function renderTerms(text, onEnd) {
  const box = h('div.terms', { tabindex: '0', 'data-focus': '' });
  // Controle da TV (e teclado do PC): com o texto selecionado, ↑/↓ rolam o texto; só na ponta o foco passa para os
  // botões. Antes o ↓ ia direto para "Recusar" e não dava para ler além do começo. Pulo sem animação (leve na TV).
  box.addEventListener('keydown', (e) => {
    const k = normKey(e);
    if (k !== 'ArrowDown' && k !== 'ArrowUp') return;
    const room = k === 'ArrowDown' ? box.scrollHeight - box.clientHeight - box.scrollTop : box.scrollTop;
    if (room <= 2 && !(k === 'ArrowDown' && onEnd)) return;
    e.preventDefault();
    e.stopPropagation();
    if (room <= 2) return onEnd();
    box.scrollTop += (k === 'ArrowDown' ? 1 : -1) * Math.min(room, Math.max(40, box.clientHeight * 0.8));
  });
  const lines = text.split(/\r?\n/);
  box.append(h('h3', lines.shift()));
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    if (/^\d+\.\s+[A-ZÀ-Ú ,]+$/.test(t)) box.append(h('h4', t));
    else if (/^Versão \d/.test(t)) box.append(h('p.faint', t));
    else box.append(h('p', t));
  }
  return box;
}

export function termsAccepted() {
  return Number(S.settings.termsAccepted || 0) >= TERMS_VERSION;
}

// Resolve quando o usuário aceitar. Sem aceite, o app não continua.
export async function ensureTerms() {
  if (termsAccepted()) return;
  const text = await termsText();
  return new Promise((resolve) => {
    const body = h('div');
    const accept = h('button.btn.primary', {
      onclick: async () => {
        accept.disabled = true;
        setSetting('termsAccepted', TERMS_VERSION);
        setSetting('termsAcceptedAt', Date.now());
        await saveNow('settings').catch(() => {});
        m.close();
        resolve();
      },
    }, ico('check'), t('Li e aceito'));
    const showTerms = () => {
      body.replaceChildren(
        h('p.muted', { style: { marginTop: 0 } }, t('Antes de começar, leia e aceite os termos de uso.'),
          TV.on ? t(' Para ler, suba até o texto: ↑ e ↓ rolam.') : ''),
        renderTerms(text, () => focusEl(accept)),
        siteLinks(),
        h('div.form-actions', h('button.btn.ghost', { onclick: refuse }, t('Recusar')), accept));
      if (TV.on) setTimeout(() => focusEl(accept), 50);
    };
    const refuse = () => {
      body.replaceChildren(
        h('div.center-state', { style: { height: 'auto', padding: '30px 10px' } },
          ico('alert'),
          h('h2', { style: { fontSize: '20px' } }, t('É preciso aceitar os termos')),
          h('p', t('O IPTVKZ só pode ser usado por quem concorda com os termos de uso. Você pode lê-los de novo e decidir.')),
          h('button.btn', { onclick: showTerms }, t('Ler os termos de novo'))));
      if (TV.on) setTimeout(() => focusEl(body.querySelector('button')), 50);
    };
    const m = modal(t('Termos de uso'), body, { wide: true, locked: true });
    showTerms();
  });
}

export async function showTermsDialog() {
  const text = await termsText();
  const when = S.settings.termsAcceptedAt ? new Date(S.settings.termsAcceptedAt).toLocaleDateString(locale()) : null;
  modal(t('Termos de uso'), [
    renderTerms(text),
    siteLinks(),
    when ? h('p.faint', { style: { margin: '12px 0 0', fontSize: '12px' } }, t('Aceitos em {when}.', { when })) : null,
  ], { wide: true });
}
