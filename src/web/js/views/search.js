// Busca global: canais, filmes e séries ao mesmo tempo.
import { t, locale } from '../core/i18n.js';
import { h, img } from '../core/util.js';
import { rankItems } from '../core/searchbox.js';
import { posterCard } from './vod.js';
import { TV } from '../tv/tv.js';

export function searchView(params, ctx) {
  const LIMIT = TV.on ? 20 : 40; // cada letra redesenha a tela: na TV, menos cartões
  const q = (params.get('q') || '').trim();
  ctx.setTitle(q ? t('Busca: “{q}”', { q }) : t('Busca'));
  const page = h('div.page');
  if (q.length < 2) {
    page.append(h('div.center-state', { style: { height: '60vh' } }, h('h2', t('O que você quer assistir?')), h('p', t('Digite pelo menos 2 letras na busca lá em cima.'))));
    return { el: page };
  }
  const best = (section) => rankItems(section, q).map((r) => r.item);
  const live = best('live');
  const movies = best('movies');
  const series = best('series');

  if (!live.length && !movies.length && !series.length) {
    page.append(h('div.center-state', { style: { height: '60vh' } }, h('h2', t('Nada encontrado')), h('p', t('Nenhum canal, filme ou série com “{q}”.', { q }))));
    return { el: page };
  }

  const block = (title, total, body, more) => h('div.search-block',
    h('h3', title, h('small', total > LIMIT ? t('{LIMIT} de {1}', { LIMIT, 1: total.toLocaleString(locale()) }) : String(total))), body, more || null);

  if (live.length) {
    const grid = h('div.ch-grid');
    for (const ch of live.slice(0, LIMIT)) {
      grid.append(h('div.ch-card', { onclick: () => ctx.navigate(`#/live?cat=${encodeURIComponent(ch.cat)}&ch=${encodeURIComponent(ch.id)}`), title: ch.name },
        img(ch.logo, ch.name), h('div.info', h('div.name', ch.name))));
    }
    page.append(block(t('Canais'), live.length, grid));
  }
  for (const [section, title, arr] of [['movies', t('Filmes'), movies], ['series', t('Séries'), series]]) {
    if (!arr.length) continue;
    const grid = h('div.poster-grid');
    for (const it of arr.slice(0, LIMIT)) grid.append(posterCard(section, it, ctx));
    page.append(block(title, arr.length, grid));
  }
  return { el: page };
}
