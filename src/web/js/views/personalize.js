// Configurações → Personalização: cor de destaque, fundo e o jeito das capas (IPTVKZ+). Sem o IPTVKZ+, um item pago é só experimentado:
// aparece na hora e volta ao sair de Configurações (core/theme.js). PC: clique e hover; TV: setas e OK, com o mesmo
// destaque do hover no foco; celular: toque. Trocar o tema só troca variáveis do CSS: nada anima.
import { t } from '../core/i18n.js';
import { h, ico } from '../core/util.js';
import { TV, focusEl } from '../tv/tv.js';
import { isBeta } from '../core/debug.js';
import { hasPlus } from '../core/premium.js';
import { ACCENTS, BACKGROUNDS, SIZES, RADII, OVERLAYS, isFree, currentTheme, savedTheme, setTheme, previewTheme, isPreviewing } from '../core/theme.js';

const PAID = t('As outras cores, os fundos Preto, Grafite e Claro e as opções das capas fazem parte do IPTVKZ+, que chega em breve.');

// Escolha de uma opção: grátis ou com IPTVKZ+, salva; senão, só prévia.
function choose(part, value, plus) {
  if (plus || isFree(part, value)) setTheme(part, value); else previewTheme(part, value);
}

// Capa de exemplo: usa as mesmas classes das capas do catálogo, então mostra na hora o tamanho, os cantos e o que
// aparece. Sem imagem da lista (nada do usuário aparece aqui).
function sampleCover() {
  return h('div.poster.cover-sample', { 'aria-hidden': 'true' },
    h('div.thumb.cover.noimg', 'IPTVKZ',
      h('div.tags', h('span.badge', 'DUB')),
      h('span.badge.gold.rating', '★ 8.4'),
      h('div.btags.over-bar', h('span.badge.year', '2024'), h('span.badge.sxe', t('T{season}:E{num}', { season: 2, num: 5 }))),
      h('div.pbar', h('i', { style: { width: '42%' } }))),
    h('div.pt', t('Título de exemplo')));
}

// Cartão "Capas": tamanho, cantos e o que aparece na capa (botões que ligam e desligam).
function coverCard(plus, cur, render) {
  const lockIco = () => h('span.chip-lock', ico('lock'));
  const opt = (part, item) => {
    const on = cur[part] === item.id;
    const locked = !item.free && !plus;
    return h('button.chip' + (on ? '.on' : ''), {
      type: 'button', 'aria-pressed': String(on), 'data-theme': part + ':' + item.id,
      'aria-label': item.label + (locked ? ', IPTVKZ+, experimentar' : ''),
      onclick: () => { choose(part, item.id, plus); render(part + ':' + item.id); },
    }, item.label, locked ? lockIco() : null);
  };
  const toggle = (o) => {
    const shown = !cur.hide.includes(o.id);
    return h('button.chip' + (shown ? '.on' : ''), {
      type: 'button', 'aria-pressed': String(shown), 'data-theme': 'hide:' + o.id,
      'aria-label': o.label + (plus ? '' : ', IPTVKZ+, experimentar'),
      onclick: () => {
        const hide = shown ? [...cur.hide, o.id] : cur.hide.filter((x) => x !== o.id);
        choose('hide', hide, plus);
        render('hide:' + o.id);
      },
    }, shown ? ico('check', 'chip-check') : null, o.label, plus ? null : lockIco());
  };
  return h('div.pref.cover-pref',
    h('div.lbl', t('Capas')), h('div.sub', t('Filmes e séries: tamanho, cantos e o que aparece em cada capa.')),
    h('div.cover-box',
      sampleCover(),
      h('div.cover-opts',
        h('div.opt-lbl', t('Tamanho')), h('div.chips', { role: 'group', 'aria-label': t('Tamanho das capas') }, ...SIZES.map((x) => opt('size', x))),
        h('div.opt-lbl', t('Cantos')), h('div.chips', { role: 'group', 'aria-label': t('Cantos das capas') }, ...RADII.map((x) => opt('radius', x))),
        h('div.opt-lbl', t('Mostrar')), h('div.chips', { role: 'group', 'aria-label': t('O que aparece na capa') }, ...OVERLAYS.map(toggle)))));
}

export function personalizeSection() {
  const sec = h('div.set-section.personalize');

  const swatch = (part, item, plus, cur) => {
    const on = cur[part] === item.id;
    const locked = !item.free && !plus;
    // no Beta, o padrão é âmbar (a cor do Beta), não vermelho
    const beta = part === 'accent' && item.id === 'red' && isBeta();
    const label = beta ? t('Padrão') : item.label;
    const color = beta ? '#ffb547' : item.color;
    return h('button.swatch' + (part === 'bg' ? '.bg' : '') + (on ? '.on' : ''), {
      type: 'button',
      title: label + (item.note ? ` (${item.note})` : ''),
      'aria-label': label + (locked ? ', IPTVKZ+, experimentar' : ''),
      'aria-pressed': String(on),
      'data-theme': part + ':' + item.id,
      // texto, não objeto: Object.assign no style não aceita variáveis do CSS
      style: part === 'bg' ? `--sw: ${color}; --sw-card: ${item.card}${item.ink ? `; color: ${item.ink}; --sw-line: #c4c4d2` : ''}` : `--sw: ${color}`,
      onclick: () => {
        if (locked) previewTheme(part, item.id); else setTheme(part, item.id);
        render(part + ':' + item.id);
      },
    },
    part === 'bg' ? h('span.sw-card') : null,
    part === 'bg' ? h('span.sw-name', label) : null,
    on ? ico('check', 'sw-check') : null,
    locked ? h('span.sw-lock', ico('lock')) : null);
  };

  function render(refocus) {
    const plus = hasPlus();
    const cur = currentTheme();
    const saved = savedTheme();
    // um pago escolhido antes (no Beta, por exemplo) e agora sem IPTVKZ+: avisa por que não está valendo
    const dropped = !plus && !isPreviewing() && Object.keys(cur).some((k) => String(cur[k]) !== String(saved[k]));
    let note;
    // tudo liberado para todos (premium.js): sem aviso; os outros casos ficam para se um dia houver item pago
    if (plus) note = '';
    else if (isPreviewing()) note = t('Prévia: o tema volta ao sair de Configurações. {PAID}', { PAID });
    else if (dropped) note = t('O tema escolhido antes é do IPTVKZ+ e não está valendo agora. {PAID}', { PAID });
    else note = t('{PAID} Escolha um para experimentar.', { PAID });
    sec.replaceChildren(
      h('h3', t('Personalização')),
      h('p', t('Cor, fundo e capas do app. Vale só neste aparelho.')),
      h('div.pref-grid',
        h('div.pref', h('div.lbl', t('Cor de destaque')), h('div.sub', t('Botões, seleção e o foco do controle.')),
          h('div.swatches', { role: 'group', 'aria-label': t('Cor de destaque') }, ...ACCENTS.map((a) => swatch('accent', a, plus, cur)))),
        h('div.pref', h('div.lbl', t('Fundo')), h('div.sub', t('Preto é bom para telas OLED. No Claro, o menu e o player continuam escuros.')),
          h('div.swatches', { role: 'group', 'aria-label': t('Fundo') }, ...BACKGROUNDS.map((b) => swatch('bg', b, plus, cur)))),
        coverCard(plus, cur, render)),
      note ? h('p.faint.plus-note' + (plus ? '' : '.locked'), { role: 'status' }, plus ? null : ico('lock'), note) : null);
    if (refocus) {
      // a tela é redesenhada: o foco do controle volta para a opção escolhida
      const el = sec.querySelector(`[data-theme="${refocus}"]`) || sec.querySelector('.swatch.on');
      if (el) TV.on ? focusEl(el) : el.focus({ preventScroll: true });
    }
  }

  render();
  // "Simular sem IPTVKZ+" (Beta) ou, na fase 2, a compra: redesenha com o que vale agora
  const onPlus = () => { if (!sec.isConnected) return window.removeEventListener('iptvkz:plus', onPlus); render(); };
  window.addEventListener('iptvkz:plus', onPlus);
  return sec;
}
