// IPTVKZ — casca do app: barra lateral, rotas, carregamento da lista ativa e teclado.
import { t, locale, tr } from './core/i18n.js';
import { $, h, ico, debounce, toast, fmtAgo, isBack, closeTopModal, confirmDialog, skPosters, skChannels, settleImages } from './core/util.js';
import { applyDebug, debugSection, tone } from './core/debug.js';
import { TV, KB, setKbNav, detectTv, applyTv, move, DIRS, focusFirst, focusEl, isNative, normKey, syncFocus, initKeyDebug, exitApp } from './tv/tv.js';
import { icon } from './core/icons.js';
import {
  S, C, api, favItems, laterItems, watchHistory, loadState, loadCatalog, clearCatalog, catalogStatus, activeList, saveNow, save, flushSaves, setSetting, buildLabel,
  sectionsLoaded, sectionsReady, onSection, workingServers,
} from './core/store.js';
import { liveView } from './views/live.js';
import { vodHome, movieView, serieView } from './views/vod.js';
import { historyView } from './views/history.js';
import { myListView } from './views/mylist.js';
import { favoritesView } from './views/favorites.js';
import { startLifeline } from './core/lifeline.js';
import { guideView } from './views/guide.js';
import { searchView } from './views/search.js';
import { settingsView } from './views/settings.js';
import { openListForm, openListPhone, welcomeView, openServers, parseServers, serverKey } from './views/lists.js';
import { overlayKey, isOverlayOpen } from './views/vodplayer.js';
import { ensureTerms, termsAccepted } from './views/terms.js';
import { reportButton } from './views/report.js';
import { initTvKeyboard } from './tv/tvkeyboard.js';
import { initSmoothScroll } from './core/smoothscroll.js';
import { VIEW_MODES, viewMode, setViewMode, applyViewMode } from './core/viewmode.js';
import { applyTheme } from './core/theme.js';
import { initSearchBox, warmSearch } from './core/searchbox.js';

const view = $('#view');
const routes = {
  live: liveView,
  movies: vodHome('movies'),
  series: vodHome('series'),
  movie: movieView,
  serie: serieView,
  guide: guideView,
  history: historyView,
  mylist: myListView,
  favorites: favoritesView,
  search: searchView,
  settings: settingsView,
};
const NAV_OF = { movie: 'movies', serie: 'series' };
// Seções da lista que cada tela usa. A lista chega por seção (a da tela atual primeiro): a tela que precisa de
// uma que ainda não chegou mostra o carregando até ela chegar. Configurações não precisa de nenhuma.
const ALL_SECTIONS = ['live', 'movies', 'series'];
const NEEDS = {
  live: ['live'], guide: ['live'], movies: ['movies'], movie: ['movies'], series: ['series'], serie: ['series'],
  // o Histórico só mostra filmes e séries: não espera os canais (na LG, abrir no Histórico levava ~1 s a mais)
  history: ['movies', 'series'], mylist: ALL_SECTIONS, favorites: ALL_SECTIONS, search: ALL_SECTIONS,
};
const SECTION_NAME = { live: t('canais'), movies: t('filmes'), series: t('séries') };
// a seção que a tela atual mostra primeiro (as telas que misturam tudo começam pelos canais)
const firstSection = () => (NEEDS[parseHash().name] || ['live'])[0];

let current = null;
let appState = 'boot'; // boot | welcome | loading | error | ready
let lastError = '';
let pollTimer = null;

const ctx = {
  navigate(hash, { replace = false } = {}) {
    if (location.hash === hash) return route();
    if (replace) location.replace(hash);
    else location.hash = hash;
  },
  setTitle(t) {
    // o nome do app já está na logo: só títulos de seção aparecem no topo
    $('#pageTitle').textContent = t === 'IPTVKZ' ? '' : t;
    document.title = t === 'IPTVKZ' ? t : `${t} · IPTVKZ`;
  },
  refreshNav: () => renderNav(),
  rerender: () => { current = null; route(); },
  // o mesmo que a tecla Voltar: volta uma tela e devolve o foco ao item de onde se saiu
  back(fallback) {
    if (history.length > 1) {
      restoreNext = true;
      backing = true; // conta como volta, não como tela nova (Voltar do celular)
      history.back();
    } else location.hash = fallback;
  },
  useList,
  refreshList,
  editList: (l) => openListForm(l, onListSaved, deleteList, { onRefresh: refreshList }),
  phoneEdit: (l) => openListPhone(l, { onSaved: onListSaved, onRefresh: refreshList, onDelete: deleteList }),
  addList: () => openListForm(null, onListSaved),
  deleteList,
};

// Tela inicial (endereço vazio, ao abrir o app): Histórico se já houver algo assistido; senão Filmes (ou TV ao Vivo, se
// a lista não tiver filmes). A lista chega por partes: enquanto faltam filmes ou séries, vale o histórico salvo. Com só
// os filmes, um histórico de séries parecia vazio: abria em Filmes, e o menu marcava Histórico quando elas chegavam.
let home = null; // { list, name }: a tela inicial já aberta; não muda sozinha enquanto a pessoa usa o app
function homeName() {
  const l = activeList();
  if (home && l && home.list === l.id) return home.name;
  let watched;
  if (C() && sectionsLoaded(NEEDS.history)) {
    const h = watchHistory();
    watched = h.inProgress.length + h.done.length > 0;
  } else {
    const saved = (l && S.progress && S.progress[l.id]) || {};
    watched = Object.keys(saved).some((k) => saved[k] && (saved[k].kind === 'movie' || saved[k].kind === 'serie-last'));
  }
  return watched ? 'history' : C() && !C().movies.items.length ? 'live' : 'movies';
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const name = path || homeName();
  return { name, params: new URLSearchParams(qs || '') };
}

// ---------- barra lateral ----------

function renderNav() {
  const { name } = parseHash();
  const active = NAV_OF[name] || name;
  const c = C();
  const count = (sec) => (c ? c[sec].items.length : 0);
  const lists = (fn, secs) => (c ? secs.reduce((n, s) => n + fn(s).length, 0) : 0);
  const history = c ? watchHistory() : { inProgress: [], done: [] };
  // recriar os links não pode tirar o foco do controle remoto
  const focused = document.activeElement;
  const refocus = focused && (focused.closest('#nav, #sideFoot')) ? focused.getAttribute('href') : null;
  // short: nome curto da barra de baixo do celular (data-short, mostrado pelo CSS)
  const link = (id, label, ic, n, short) =>
    h('a' + (active === id ? '.active' : ''), { href: `#/${id}`, 'data-short': short || label }, ico(ic), h('span', label),
      n ? h('span.count', n.toLocaleString(locale())) : null);
  // Salvos: Minha lista e Favoritos num item só, em todo aparelho (as duas telas têm abas para trocar entre elas)
  const savedN = lists(laterItems, ['movies', 'series']) + lists(favItems, ['live', 'movies', 'series']);
  const saved = h('a' + (active === 'mylist' || active === 'favorites' ? '.active' : ''), { href: '#/mylist', 'data-short': t('Salvos') },
    ico('heart'), h('span', t('Salvos')), savedN ? h('span.count', savedN.toLocaleString(locale())) : null);
  $('#nav').replaceChildren(
    link('history', t('Histórico'), 'history', history.inProgress.length + history.done.length),
    link('live', t('TV ao Vivo'), 'tv', count('live'), t('Ao vivo')),
    link('movies', t('Filmes'), 'film', count('movies')),
    link('series', t('Séries'), 'series', count('series')),
    link('guide', t('Guia'), 'guide'),
    saved,
  );
  const gear = $('#topSettings');
  if (gear) gear.classList.toggle('active', active === 'settings');
  const status = h('div.status');
  if (appState === 'loading') status.append(h('div.spinner.small'), h('span', t('Carregando lista...')));
  else if (pollTimer) status.append(h('div.spinner.small'), h('span', t('Atualizando lista...')));
  else if (c) status.append(h('span', t('Lista atualizada {0}', { 0: fmtAgo(c.updatedAt) })));
  // versão, build e modo no rodapé (o completo, com commit e data, fica em Configurações → Sobre)
  const b = buildLabel();
  const ver = h('div.build-tag', { title: `${b.mode}${b.detail ? ' · ' + b.detail : ''}` },
    h('span', b.short), h('span.build-mode' + (b.dev ? '.dev' : ''), b.dev ? t('Beta') : t('Prod')));
  $('#sideFoot').replaceChildren(link('settings', t('Configurações'), 'settings'), status, ver);
  if (refocus) {
    const again = document.querySelector(`#nav a[href="${refocus}"], #sideFoot a[href="${refocus}"]`);
    if (again) again.focus({ preventScroll: true });
  }
}

function renderListSwitch() {
  const box = $('#listSwitch');
  box.replaceChildren();
  // Sem lista: no lugar do botão da lista, um atalho para adicionar (mesmo papel do botão da tela de boas-vindas).
  // No celular ele ocupa o 6º lugar da barra de baixo, que ficava vazio.
  if (!S.lists.length) {
    box.append(h('button.list-btn.list-add', { title: t('Adicionar lista'), onclick: () => ctx.addList() },
      ico('plus'),
      h('div.meta', h('div.name', h('span.full', t('Adicionar lista')), h('span.short', t('Adicionar'))), h('div.sub', t('M3U ou Xtream Codes')))));
    return;
  }
  const cur = activeList();
  const menu = h('div.list-menu.hidden');
  const btn = h('button.list-btn', {
    onclick: (e) => {
      e.stopPropagation();
      menu.classList.toggle('hidden');
      if (TV.on && !menu.classList.contains('hidden')) focusEl(menu.querySelector('.cur') || menu.querySelector('button'));
    },
  },
    ico(cur.type === 'xtream' ? 'server' : 'link'),
    h('div.meta', h('div.name', cur.name), h('div.sub', cur.type === 'xtream' ? t('Xtream Codes') : t('Lista M3U'))),
    ico('chevronDown'));
  for (const l of S.lists) {
    // status de cada lista (a da tela e as outras, verificadas por trás): só indica, não impede a troca
    menu.append(h('button' + (l.id === cur.id ? '.cur' : ''), { onclick: () => { menu.classList.add('hidden'); if (l.id !== cur.id) useList(l.id); } },
      l.id === cur.id ? ico('check') : h('span', { style: { width: '20px' } }),
      // o status vai embaixo do nome: ao lado, num menu estreito, cortava o nome ("Cont...")
      h('span.lm-name', h('span.lm-row', h('span.lm-label', l.name), h('span.ldot', { 'data-ldot': l.id })), h('span.lm-st', { 'data-lstat': l.id }))));
  }
  menu.append(h('div.sep'),
    h('button', { onclick: () => { menu.classList.add('hidden'); ctx.addList(); } }, ico('plus'), t('Adicionar lista')),
    h('button', { onclick: () => { menu.classList.add('hidden'); ctx.navigate('#/settings'); } }, ico('settings'), t('Gerenciar listas')));
  box.append(btn, menu);
  paintListStatus();
}

document.addEventListener('mousedown', (e) => {
  if (popOpen && !$('#listStatus').contains(e.target)) setPop(false);
  const box = $('#listSwitch');
  if (!box.contains(e.target)) box.querySelector('.list-menu')?.classList.add('hidden');
});

// ---------- status da lista (bolinha verde/vermelha) ----------

const STATUS_EVERY = 2 * 60 * 1000; // lista
const NET_EVERY = 15 * 1000; // internet
const STATUS_INFO = {
  active: ['ok', t('Ativa')],
  expiring: ['warn', t('Vence em breve')],
  expired: ['bad', t('Lista expirada')],
  banned: ['bad', t('Conta bloqueada')],
  disabled: ['bad', t('Conta desativada')],
  refused: ['bad', t('Acesso recusado')],
  offline: ['warn', t('Lista fora do ar')],
  blocked: ['bad', t('Bloqueada pela rede')],
  // endereço da lista: não existe mais na internet (domínio expirado) / esta rede não o acha (sem saber por quê)
  gone: ['bad', t('Endereço não existe')],
  notfound: ['warn', t('Endereço não encontrado')],
  local: ['idle', t('Arquivo local')],
  unknown: ['idle', t('Lista não verificada')],
};
const STATUS_DETAIL = {
  expired: t('A assinatura desta lista venceu. Renove com o seu provedor.'),
  banned: t('O provedor bloqueou esta conta.'),
  disabled: t('O provedor desativou esta conta.'),
  refused: t('O servidor recusou o acesso: a lista pode ter expirado ou o usuário e a senha mudaram.'),
  refusedM3u: t('O provedor não entregou a lista: o link pode ter expirado ou mudado.'),
  offline: t('O servidor da lista não respondeu. Pode ser temporário.'),
  blocked: t('A rede que você está usando não deixa este aparelho chegar ao endereço desta lista (bloqueio da rede ou da operadora, ou problema no roteador). Não é um problema do IPTVKZ. Em outra rede o resultado pode ser outro; consulte o provedor da lista para mais informações.'),
  gone: t('O endereço desta lista não existe mais na internet: o domínio pode ter expirado ou mudado. Peça o link atualizado ao seu provedor.'),
  notfound: t('Esta rede não encontrou o endereço desta lista. Confira o link; se ele funciona em outro aparelho, teste este em outra rede.'),
  unknown: t('Sem conexão no momento: a lista será verificada quando a conexão voltar.'),
  local: t('Lista de arquivo: não dá para saber se os links ainda funcionam.'),
};

let status = { listId: null, data: null, checking: false, at: 0 };
let net = { state: 'checking', ms: null, at: 0 };
let netPromise = null;
const fmtDate = (ms) => new Date(ms).toLocaleDateString(locale());

// Tudo certo = só um ponto discreto no topo. Problema = o ponto ganha texto e aparece um
// aviso fixo, que fica enquanto o problema existir. Os detalhes ficam no painel do ponto.
let popOpen = false;
let lastSig = '';
let bannerKey = '';
let dismissedBanner = '';

function isPlaying() {
  return isOverlayOpen() || (current && current.name === 'live' && !!parseHash().params.get('ch'));
}

const SLOW_NET_MS = 1500; // a TV mede mais devagar que o PC; abaixo disso os vídeos rodam normal

function statusModel() {
  const n = {
    checking: { tone: 'idle', label: 'Verificando...', detail: '' },
    online: { tone: 'ok', label: t('Conectada'), detail: net.ms != null ? `${net.ms} ms` : '' },
    offline: { tone: 'bad', label: t('Sem internet'), detail: t('Confira o Wi-Fi ou o cabo do computador.') },
    noserver: { tone: 'bad', label: t('Sem conexão'), detail: t('Este aparelho não está falando com o computador do IPTVKZ.') },
  }[net.state];
  // Conectado, mas demorando a responder (o teste é um pedido pequeno: normal fica bem abaixo de 300 ms).
  // Aí os vídeos demoram e travam por causa da internet, não do app: a bolinha avisa em amarelo.
  // lenta de verdade: duas medições seguidas acima do limite, nenhuma com o servidor ocupado (montando uma lista, a
  // resposta demora por causa dele, não da internet) e sem lista carregando nesta tela
  if (net.state === 'online' && net.slowRuns >= 2 && appState !== 'loading') {
    Object.assign(n, { tone: 'warn', label: t('Internet instável'), detail: t('{ms} ms para responder. Vídeos podem demorar a abrir ou travar.', { ms: net.ms }) });
  }
  let list = null;
  const al = activeList();
  if (al) {
    const d = status.data;
    const [tone, label] = !d ? ['idle', 'Verificando...'] : STATUS_INFO[d.state] || ['idle', t('Desconhecido')];
    let sub = '';
    if (d && d.expires) {
      const days = Math.ceil((d.expires - Date.now()) / 86400000);
      sub = d.state === 'expiring' ? (days <= 1 ? t('vence hoje') : t('em {days} dias', { days })) : d.state === 'expired' ? t('em {0}', { 0: fmtDate(d.expires) }) : t('até {0}', { 0: fmtDate(d.expires) });
    }
    list = {
      tone, label, sub, name: al.name, state: d ? d.state : null,
      detail: (d && STATUS_DETAIL[refusedKey(al, d.state)]) || '',
      cons: d && d.maxCons ? t('{0} de {maxCons} conexões em uso', { 0: d.activeCons || 0, maxCons: d.maxCons }) : '',
    };
  }
  const netBad = n.tone === 'bad' || n.tone === 'warn';
  const listLoud = list && (list.tone === 'bad' || list.tone === 'warn');
  const pill = netBad ? n : listLoud ? list : null;
  const allGood = n.tone === 'ok' && (!list || list.tone === 'ok' || list.state === 'local');
  const tone = pill ? pill.tone : allGood ? 'ok' : 'idle';
  return { net: n, list, tone, loud: !!pill, text: pill ? pill.label : allGood ? t('Conectado') : 'Verificando...' };
}

function verifyNow() {
  if (status.checking) return;
  checkNet().then(() => checkListStatus());
}

function setPop(open) {
  popOpen = open;
  renderListStatus();
  const box = $('#listStatus');
  if (TV.on) setTimeout(() => focusEl(box.querySelector(open ? '.status-refresh' : '.status-pill')), 30);
}

function statusLine(tone, title, label, sub, details) {
  return h('div.status-line', h('span.status-dot.' + tone),
    h('div.status-body',
      h('div.status-name', title),
      h('div.status-value', label, sub ? ` ${sub}` : ''),
      details.filter(Boolean).map((t) => h('div.status-note', t))));
}

function renderListStatus() {
  const box = $('#listStatus');
  const m = statusModel();
  const sig = JSON.stringify([m, popOpen]);
  if (sig !== lastSig) {
    lastSig = sig;
    // reconstrói sem tirar o foco do controle remoto
    const a = document.activeElement;
    const focus = box.contains(a) ? a.dataset.sf : null;
    const pill = h('button.status-pill.' + m.tone + (m.loud ? '.loud' : ''), {
      'data-sf': 'pill', title: t('Status da internet e da lista'), 'aria-label': t('Status: {text}', { text: m.text }), 'aria-expanded': String(popOpen),
      onclick: () => setPop(!popOpen),
    }, h('span.status-dot.' + m.tone), h('span', m.text));
    const pop = popOpen ? h('div.status-pop',
      statusLine(m.net.tone, t('Internet'), m.net.label, '', [m.net.detail]),
      m.list ? statusLine(m.list.tone, m.list.name, m.list.label, m.list.sub, [m.list.detail, m.list.cons]) : null,
      h('div.status-foot', h('span.status-when'),
        h('button.btn.small.status-refresh', { 'data-sf': 'refresh', onclick: verifyNow }, ico('refresh'), h('span.status-refresh-label', t('Verificar agora'))))) : null;
    box.replaceChildren(pill, pop);
    if (focus) { const el = box.querySelector(`[data-sf="${focus}"]`); if (el) el.focus({ preventScroll: true }); }
  }
  const refresh = box.querySelector('.status-refresh');
  if (refresh) {
    refresh.classList.toggle('spin', status.checking);
    refresh.querySelector('.status-refresh-label').textContent = status.checking ? 'Verificando...' : t('Verificar agora');
    box.querySelector('.status-when').textContent = status.at
      ? t('Verificado às {0}', { 0: new Date(status.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) }) : '';
  }
  renderBanner(m);
}

function bannerModel(m) {
  if (net.state === 'noserver' || net.state === 'offline') {
    return {
      key: 'net:' + net.state, tone: 'bad',
      text: net.state === 'offline' ? t('Sem conexão com a internet. Os canais voltam quando a conexão retornar.') : t('Sem conexão com o computador do IPTVKZ. Confira se ele está ligado e na mesma rede.'),
    };
  }
  if (!m.list || !m.list.state || !(m.list.tone === 'bad' || m.list.tone === 'warn')) return null;
  const text = m.list.state === 'expiring' ? t('“{name}” vence {1}. Renove com o seu provedor para não ficar sem canais.', { name: m.list.name, 1: /^em /.test(m.list.sub) ? m.list.sub : 'hoje' }) : `“${m.list.name}”: ${m.list.detail}`;
  return { key: `${status.listId}:${m.list.state}`, tone: m.list.tone, text, list: true, state: m.list.state };
}

function renderBanner(m) {
  const box = $('#statusBanner');
  const b = bannerModel(m);
  const key = b && b.key !== dismissedBanner ? b.key : '';
  if (key === bannerKey) return;
  bannerKey = key;
  if (!key) return box.replaceChildren();
  box.replaceChildren(h('div.status-banner.' + b.tone, { role: 'status' },
    ico('alert'),
    h('span.status-banner-text', b.text),
    // bloqueada pela rede, endereço não encontrado ou fora do ar: o atalho para outro servidor (ou outro link)
    b.list && ['blocked', 'notfound', 'gone', 'offline'].includes(b.state) ? otherAddressButton(activeList(), '.small')
      : b.list ? h('button.btn.small', { onclick: () => ctx.editList(activeList()) }, t('Editar lista')) : null,
    h('button.btn.small.ghost', { onclick: verifyNow }, t('Verificar de novo')),
    h('button.icon-btn', { title: t('Dispensar'), 'aria-label': t('Dispensar aviso'), onclick: () => { dismissedBanner = b.key; renderBanner(statusModel()); } }, ico('close'))));
}

function checkNet() {
  if (netPromise) return netPromise;
  netPromise = (async () => {
    const prev = net.state;
    let state;
    let ms = null;
    let busy = false;
    try {
      const r = await api('/api/net');
      state = r.online ? 'online' : 'offline';
      ms = r.ms ?? null;
      busy = !!r.busy;
    } catch {
      state = 'noserver';
    }
    // medição com o servidor ocupado não conta, nem para lenta nem para rápida
    const slow = state === 'online' && ms != null && ms > SLOW_NET_MS;
    const slowRuns = busy ? (net.slowRuns || 0) : slow ? (net.slowRuns || 0) + 1 : 0;
    net = { state, ms, at: Date.now(), slowRuns };
    renderListStatus();
    if (prev !== state && prev !== 'checking') {
      if (state === 'online') {
        toast(t('Conexão restabelecida'), 'ok');
        checkListStatus();
      } else if (isPlaying()) {
        toast(state === 'offline' ? t('Sem conexão com a internet') : t('Perdeu a conexão com o computador do IPTVKZ'), 'error', 6000);
      }
    }
  })().finally(() => { netPromise = null; });
  return netPromise;
}

async function checkListStatus() {
  const list = activeList();
  if (!list) { status = { listId: null, data: null, checking: false, at: 0 }; return renderListStatus(); }
  // lista que acabou de virar a da tela: começa com o que a verificação por trás já sabe (a tela de bloqueio de uma
  // lista vencida aparece na hora); a verificação de agora confirma
  if (status.listId !== list.id) status = { listId: list.id, data: (otherStatus.get(list.id) || {}).data || null, checking: false, at: 0 };
  else if (status.checking) return;
  const prev = status.data && status.data.state;
  status.checking = true;
  renderListStatus();
  if (netPromise) await netPromise;
  let data;
  if (net.state !== 'online' && net.state !== 'checking') {
    // sem internet não dá para concluir nada sobre a lista
    data = { state: 'unknown', checkedAt: Date.now() };
  } else {
    try {
      data = await api(`/api/list-status?list=${encodeURIComponent(list.id)}`);
    } catch {
      data = { state: 'unknown', checkedAt: Date.now() };
    }
  }
  if (status.listId !== list.id) return; // trocou de lista enquanto verificava
  status.data = data;
  status.checking = false;
  status.at = Date.now();
  renderListStatus();
  paintListStatus();
  const [tone] = STATUS_INFO[data.state] || ['idle'];
  if (tone === 'bad' && prev !== data.state && isPlaying()) toast(`${list.name}: ${STATUS_DETAIL[refusedKey(list, data.state)]}`, 'error', 9000);
  // a lista passou a ser bloqueada (ou foi liberada): a tela troca, a não ser que esteja vendo algo agora
  if (!!BLOCK_INFO[prev] !== !!BLOCK_INFO[data.state] && !isPlaying() && parseHash().name !== 'settings') {
    if (!BLOCK_INFO[data.state] && appState === 'error') loadActive();
    else { current = null; route(); }
  }
  if (data.state === 'offline' && net.state === 'online') suggestServer(list);
  // principal fora do ar, funcionando por um reserva: o player já começa por ele, e avisa uma vez por servidor.
  // O principal voltou: os vídeos voltam a abrir por ele.
  if (data.via) workingServers.set(list.id, data.via);
  else if (['active', 'expiring'].includes(data.state)) workingServers.delete(list.id);
  if (data.via && !viaShown.has(`${list.id}|${data.via}`)) {
    viaShown.add(`${list.id}|${data.via}`);
    toast(t('O servidor principal de “{name}” não respondeu. Usando {1}.', { name: list.name, 1: String(data.via).replace(/^https?:\/\//, '') }), 'info', 9000);
  }
}
const viaShown = new Set();

// ---------- status das outras listas ----------
// Além da lista da tela (a cada 2 min), as outras são verificadas por trás, uma de cada vez e bem mais espaçado:
// leve na TV (um pedido pequeno por vez, sem baixar a lista) e nunca com vídeo tocando. O resultado aparece no
// seletor de listas e em Configurações; não impede a troca (a tela de bloqueio vale quando a lista fica ativa).
const OTHERS_EVERY = 12 * 60 * 1000;
const otherStatus = new Map(); // id da lista -> { data, at }
let othersBusy = false;

// Preenche os lugares que mostram o status de uma lista ([data-lstat="id"]: o seletor e os cartões de
// Configurações). Só troca esses pedaços: a tela não redesenha nem perde a rolagem ou o foco.
function paintListStatus() {
  // a bolinha fica ao lado do nome ([data-ldot]); o texto (vence em breve, vencida, fora do ar...) embaixo dele
  // ([data-lstat]), só quando não está tudo bem
  for (const el of document.querySelectorAll('[data-ldot], [data-lstat]')) {
    const dot = el.hasAttribute('data-ldot');
    const st = listStatusOf(el.getAttribute(dot ? 'data-ldot' : 'data-lstat'));
    const sig = st ? st.state : '';
    if (el.dataset.sig === sig) continue;
    el.dataset.sig = sig;
    el.title = st ? st.label : '';
    if (dot) el.replaceChildren(...(st ? [h('span.status-dot.' + st.tone)] : []));
    else el.replaceChildren(...(st && st.tone !== 'ok' ? [h('span', st.label)] : []));
  }
}

// [tom, texto] do status conhecido de uma lista, ou null (ainda não verificada, ou sem como verificar)
function listStatusOf(id) {
  const a = activeList();
  const data = a && a.id === id && status.listId === id ? status.data : (otherStatus.get(id) || {}).data;
  if (!data || data.state === 'unknown' || data.state === 'local') return null;
  const [tone, label] = STATUS_INFO[data.state] || [];
  return tone ? { tone, label, state: data.state } : null;
}

async function checkOtherLists() {
  if (othersBusy || document.hidden || isPlaying() || net.state !== 'online') return;
  const a = activeList();
  // a que está esperando há mais tempo (lista de arquivo não tem o que verificar)
  const due = S.lists.filter((l) => (!a || l.id !== a.id) && !(l.type !== 'xtream' && l.source === 'file'))
    .map((l) => ({ l, at: (otherStatus.get(l.id) || {}).at || 0 }))
    .filter((x) => Date.now() - x.at > OTHERS_EVERY)
    .sort((x, y) => x.at - y.at)[0];
  if (!due) return;
  othersBusy = true;
  try {
    const data = await api(`/api/list-status?list=${encodeURIComponent(due.l.id)}`);
    otherStatus.set(due.l.id, { data, at: Date.now() });
  } catch {
    otherStatus.set(due.l.id, { data: null, at: Date.now() }); // tenta de novo na próxima rodada
  } finally {
    othersBusy = false;
  }
  paintListStatus();
}

// Servidor em uso fora do ar, com internet funcionando: testa os outros servidores da mesma conta e sugere
// trocar para o mais rápido que responder. Sem internet não sugere (o problema é outro). Uma vez por servidor
// a cada sessão, para não insistir.
const suggested = new Set();
async function suggestServer(list) {
  if (list.type !== 'xtream' || !(list.servers || []).length) return;
  const key = `${list.id}|${list.server}`;
  if (suggested.has(key)) return;
  suggested.add(key);
  let r;
  try {
    r = await api('/api/list-speed', { method: 'POST', body: JSON.stringify({ id: list.id, server: list.server, servers: list.servers, username: list.username }) });
  } catch { return; }
  const ok = r.results.filter((x, i) => i > 0 && x.ms != null).sort((a, b) => a.ms - b.ms)[0];
  if (!ok || r.results[0].ms != null) return; // nenhum outro responde, ou o em uso voltou
  const short = (s) => String(s).replace(/^https?:\/\//, '');
  toast(t('O servidor {0} não está respondendo. {1} está funcionando.', { 0: short(list.server), 1: short(ok.server) }), 'error', 15000, {
    label: t('Usar este'),
    fn: async () => {
      const i = S.lists.findIndex((l) => l.id === list.id);
      if (i < 0) return;
      const old = S.lists[i];
      S.lists[i] = { ...old, server: ok.server, servers: [old.server, ...(old.servers || []).filter((s) => s !== ok.server)] };
      await saveNow('lists');
      toast(t('Usando {0}', { 0: short(ok.server) }), 'ok');
      refreshList(list.id);
    },
  });
}

// Ao voltar para o app, atualiza na hora (sem repetir se acabou de verificar).
function refreshIfStale() {
  if (document.hidden) return;
  if (Date.now() - net.at > 5000) checkNet();
  if (S.lists.length && Date.now() - status.at > 30000) checkListStatus();
}

// ---------- rotas ----------

function unmount() {
  if (current && current.destroy) {
    try { current.destroy(); } catch (e) { console.error(e); }
  }
  current = null;
}

function showState(el, title) {
  unmount();
  view.classList.add('no-scroll');
  view.replaceChildren(el);
  if (title) ctx.setTitle(title);
}

// ---------- ao voltar: a tela reaparece onde estava, com o mesmo item selecionado (PC, TV e celular) ----------
const FOCUS_ITEM = '.poster, .ch-card, .ep, .g-ch';
const SCROLLER = '.vod-content, .ch-scroll';
const focusMemory = new Map(); // hash -> item selecionado e posições de rolagem
let restoreNext = false;
let routeHash = location.hash;
// No PC o clique não dá foco ao card: guarda o último card clicado/tocado para lembrar dele ao sair da tela.
let lastPicked = null;
view.addEventListener('click', (e) => {
  const it = e.target.closest && e.target.closest(FOCUS_ITEM);
  if (it) lastPicked = it;
}, true);

const shelfName = (el) => {
  const s = el.closest('.shelf');
  const t = s && s.querySelector('h3');
  return t ? t.textContent : null;
};

function rememberFocus() {
  const a = document.activeElement;
  let item = a && a.closest && view.contains(a) && a.closest(FOCUS_ITEM);
  if (!item && lastPicked && view.contains(lastPicked)) item = lastPicked;
  lastPicked = null;
  if (!item) return;
  const box = item.closest(SCROLLER);
  const row = item.closest('.shelf-row');
  focusMemory.set(routeHash, {
    title: item.title,
    sel: box ? (box.matches('.vod-content') ? '.vod-content' : '.ch-scroll') : null, // null: rola a tela inteira
    top: box ? box.scrollTop : view.scrollTop,
    y: item.getBoundingClientRect().top,
    rowLeft: row ? row.scrollLeft : null, // posição dentro da fileira
    shelf: shelfName(item), // o mesmo filme pode estar em duas fileiras: volta na de onde saiu
  });
}

// A lista recarrega aos poucos: rola até onde estava e espera o item aparecer.
function restoreFocus(mem, tries = 24) {
  const box = mem.sel ? view.querySelector(mem.sel) : view;
  if (box) box.scrollTop = mem.top;
  const near = (el) => Math.abs(el.getBoundingClientRect().top - mem.y);
  let cands = [...view.querySelectorAll(FOCUS_ITEM)].filter((el) => el.title === mem.title);
  const same = mem.shelf ? cands.filter((el) => shelfName(el) === mem.shelf) : [];
  if (same.length) cands = same;
  const found = cands.sort((p, q) => near(p) - near(q))[0];
  if (found) {
    const row = found.closest('.shelf-row');
    if (row && mem.rowLeft != null) row.scrollLeft = mem.rowLeft;
    if (box) box.scrollTop = mem.top; // as fileiras que encheram enquanto isso podem ter mexido na altura
    if (TV.on || KB.on) return focusEl(found);
    // mouse/toque: seleciona sem rolar nada, para a tela ficar exatamente como estava
    if (!found.hasAttribute('tabindex')) found.tabIndex = -1;
    found.focus({ preventScroll: true });
    return;
  }
  if (tries > 0) setTimeout(() => restoreFocus(mem, tries - 1), 100);
  else if (TV.on || KB.on) focusFirst();
}

// A tela trocou por baixo do foco: o cartão focado pode ter saído da página (ex.: abrir um canal ao vivo pelo
// controle). Sair da página não dispara evento de foco, então a moldura vermelha e o destaque ficavam no lugar dele,
// por cima do player. Aqui o destaque passa a seguir o foco de verdade (ou some, se não houver foco).
function settleFocus() {
  if (TV.on || KB.on) setTimeout(() => syncFocus(), 0);
}

function route() {
  const { name, params } = parseHash();
  rememberFocus();
  routeHash = location.hash;
  const goingBack = restoreNext;
  restoreNext = false;
  renderNav();
  const search = $('#globalSearch');
  if (name !== 'search' && document.activeElement !== search) search.value = '';

  if (!S.lists.length && name !== 'settings') {
    appState = 'welcome';
    return showState(welcomeView(() => ctx.addList()), 'IPTVKZ');
  }
  const blocked = name !== 'settings' && listBlocked();
  // a tela de bloqueio já explica: o aviso do topo, igual, sai enquanto ela está aberta
  document.body.classList.toggle('list-blocked', !!blocked);
  if (blocked) return showBlocked(blocked);
  // A lista carregando não prende o app: Configurações continua aberta para trocar ou excluir.
  if (appState === 'loading' && name !== 'settings') {
    if (current && showLoading) showLoading();
    return;
  }
  if (appState === 'error' && name !== 'settings') return showError();
  if (!C() && name !== 'settings') return;
  const need = NEEDS[name] || NEEDS.live;
  if (name !== 'settings' && !sectionsLoaded(need)) {
    const hash = location.hash;
    const missing = need.filter((sec) => !sectionsLoaded([sec])).map((sec) => SECTION_NAME[sec]);
    const what = missing.length > 1 ? `${missing.slice(0, -1).join(', ')} e ${missing[missing.length - 1]}` : missing[0];
    const posters = !need.includes('live') || need.length > 1;
    showState(h('div.page.sk-page',
      h('div.sk-status', h('div.spinner.small'), h('span', t('Carregando {what}...', { what }))),
      posters ? h('div.poster-grid', skPosters(18)) : h('div.ch-grid', skChannels(24))), 'IPTVKZ');
    sectionsReady(need).then((ok) => { if (ok && location.hash === hash) route(); });
    return;
  }

  if (!location.hash.replace(/^#\/?/, '').split('?')[0]) home = { list: activeList()?.id, name };
  if (current && current.name === name && current.update && current.update(params)) return settleFocus();
  unmount();
  const make = routes[name] || routes.live;
  let res;
  try {
    res = make(params, ctx);
  } catch (e) {
    console.error(e);
    res = { el: h('div.center-state', h('h2', t('Algo deu errado')), h('p', tr(e.message))) };
  }
  current = { name, ...res };
  view.classList.toggle('no-scroll', !!res.noScroll);
  // volta ao topo antes de trocar o conteúdo: depois, ler/mudar a rolagem obrigaria a TV a calcular o layout
  // da tela nova na hora (era ~80 ms na LG)
  if (view.scrollTop) view.scrollTop = 0;
  if (TV.on) settleImages(350);
  view.replaceChildren(res.el);
  settleFocus();
  paintListStatus(); // status das listas nos cartões de Configurações
  // voltando: a tela reaparece onde estava, em qualquer plataforma
  const mem = goingBack && focusMemory.get(location.hash);
  if (mem) setTimeout(() => restoreFocus(mem), 30);
  else if (TV.on) {
    // depois de trocar de tela, o foco vai para o conteúdo (e não fica preso na barra lateral)
    setTimeout(() => {
      const a = document.activeElement;
      if (a && a.dataset && a.dataset.native) return; // teclado da TV aberto: o foco não pode sair do campo
      const inContent = a && a !== document.body && document.contains(a) && view.contains(a);
      // janela fechando (.closing, sai em 200 ms) não conta: lista que carrega rápido chegava aqui antes dela sumir
      // e a tela ficava sem foco nenhum
      if (!inContent && !document.querySelector('.modal-back:not(.closing), .vod-overlay, .tvkb')) focusFirst();
    }, 30);
  }
}

// Lista que o provedor não libera mais (vencida, bloqueada, desativada, acesso recusado): nada da lista abre,
// porque nenhum canal ou vídeo vai tocar. A tela explica e oferece o que dá para fazer. "Fora do ar" não bloqueia
// (costuma ser passageiro) e Configurações continua aberta. Vale em PC, TV (foco no primeiro botão) e celular.
const BLOCK_INFO = {
  expired: [t('Esta lista expirou'), t('A assinatura venceu. Fale com o seu provedor para renovar; depois toque em “Verificar de novo”.')],
  banned: [t('O provedor bloqueou esta conta'), t('Fale com o seu provedor para entender o motivo e liberar a conta.')],
  disabled: [t('O provedor desativou esta conta'), t('Fale com o seu provedor para reativar a conta.')],
  refused: [t('O provedor recusou o acesso'), t('A lista pode ter expirado, ou o usuário e a senha mudaram. Confira com o seu provedor e, se mudou algo, edite a lista.')],
  // lista M3U por link: não há usuário e senha para conferir, e sim o link
  refusedM3u: [t('O provedor não entregou a lista'), t('O link pode ter expirado ou mudado. Confira com o seu provedor e, se ele mandou um link novo, edite a lista.')],
};
// "recusado" de uma lista M3U por link tem texto próprio (fala do link, não de usuário e senha)
function refusedKey(list, state) {
  return state === 'refused' && list && list.type !== 'xtream' ? 'refusedM3u' : state;
}
function listBlocked() {
  const l = activeList();
  return l && status.listId === l.id && status.data && BLOCK_INFO[status.data.state] ? status.data.state : null;
}
// Botões das telas de erro, sempre do mesmo jeito: a ação principal sozinha em cima; as outras embaixo, do mesmo
// tamanho (no celular, em duas colunas); excluir por último, discreto, separado do resto. Antes eram uma fileira
// solta que quebrava em tamanhos diferentes no celular.
function stateActions(primary, more, danger) {
  const rest = (more || []).filter(Boolean);
  return h('div.state-actions',
    primary,
    rest.length ? h('div.state-more', ...rest) : null,
    danger || null);
}

// Lista Xtream com outros servidores do mesmo provedor: nas telas de erro e de bloqueio, dá para tentar outro
// servidor na hora (seletor no PC e no celular; botões na TV, onde o controle anda melhor entre botões) e
// testar todos (a tela Servidores, com o teste de velocidade). Sem outros servidores, não aparece nada.
// "Outro servidor": abre Servidores com o campo de endereço aberto. Ao fechar, se os servidores mudaram,
// a lista carrega de novo (o app tenta o servidor em uso e depois os outros, na ordem).
function addServer(list) {
  const cur = S.lists.find((l) => l.id === list.id) || list;
  const before = JSON.stringify([cur.server, cur.servers || []]);
  const reload = () => { status.at = 0; checkListStatus(); loadActive(true); };
  openServers(cur, reload, () => {
    const now = S.lists.find((l) => l.id === list.id);
    if (now && JSON.stringify([now.server, now.servers || []]) !== before) reload();
  }, { add: true });
}

// Botão da tela de erro e da faixa do topo para quando o endereço não funciona nesta rede (bloqueado, fora do ar,
// não encontrado): Xtream ganha "Outro servidor" (abre Servidores para adicionar um endereço que o provedor dê para a
// mesma conta); M3U por link, "Outro link" (o Editar). Lista de arquivo: nada. Texto curto: no celular os botões
// ficam em duas colunas, e "Adicionar outro servidor" não cabia.
function otherAddressButton(list, cls = '') {
  if (!list) return null;
  if (list.type === 'xtream') return h('button.btn' + cls, { onclick: () => addServer(list) }, ico('plus'), t('Outro servidor'));
  if (list.source !== 'file') return h('button.btn' + cls, { onclick: () => ctx.editList(list) }, ico('link'), t('Outro link'));
  return null;
}

function serverPicker(list) {
  if (!list || list.type !== 'xtream') return null;
  const main = parseServers(list.server)[0] || list.server;
  const others = parseServers((list.servers || []).join('\n')).filter((s) => serverKey(s) !== serverKey(main));
  if (!others.length) return null;
  const short = (s) => String(s).replace(/^https?:\/\//, '');
  const use = async (server) => {
    const i = S.lists.findIndex((l) => l.id === list.id);
    if (i < 0) return;
    S.lists[i] = { ...S.lists[i], server, servers: [main, ...others.filter((x) => x !== server)] };
    await saveNow('lists').catch(() => {});
    toast(t('Tentando com {0}', { 0: short(server) }), 'info');
    status.at = 0;
    checkListStatus();
    loadActive(true);
  };
  const testAll = h('button.btn.ghost.small', {
    onclick: () => openServers(S.lists.find((l) => l.id === list.id) || list, () => { status.at = 0; checkListStatus(); loadActive(true); }),
  }, ico('server'), t('Testar servidores'));
  let choose;
  if (TV.on) {
    choose = h('div.server-try-row', ...others.slice(0, 3).map((s) => h('button.btn', { onclick: () => use(s) }, ico('refresh'), short(s))));
  } else {
    const sel = h('select.input', { 'aria-label': t('Outro servidor') }, ...others.map((s) => h('option', { value: s }, short(s))));
    choose = h('div.server-try-row', sel, h('button.btn', { onclick: () => use(sel.value) }, ico('refresh'), t('Tentar com este')));
  }
  return h('div.server-try',
    h('div.server-try-title', ico('server'), h('span', t('Tentar outro servidor'))),
    h('p.muted', t('Em uso: {0}', { 0: short(main) })),
    choose,
    testAll);
}

function showBlocked(state) {
  const list = activeList();
  const [title, text] = BLOCK_INFO[refusedKey(list, state)];
  const again = h('button.btn.primary', {
    onclick: async () => {
      again.disabled = true;
      again.textContent = 'Verificando...';
      status.at = 0;
      await checkListStatus();
      current = null;
      route();
    },
  }, ico('refresh'), t('Verificar de novo'));
  const remove = async () => {
    if (!await confirmDialog(t('Excluir lista?'), t('“{name}” sai deste aparelho, com os favoritos e o histórico dela.', { name: list.name }), t('Excluir'))) return;
    await deleteList(list.id);
  };
  showState(h('div.center-state.blocked-list',
    ico('alert'),
    h('h2', title),
    h('p', h('b', list.name), ` · ${text}`),
    h('p.muted', t('Enquanto isso, os canais, filmes e séries desta lista ficam indisponíveis.')),
    stateActions(again, [
      h('button.btn', { onclick: () => ctx.editList(list) }, ico('edit'), t('Editar lista')),
      S.lists.length > 1
        ? h('button.btn', { onclick: () => ctx.navigate('#/settings') }, ico('settings'), t('Trocar de lista'))
        : h('button.btn', { onclick: () => ctx.addList() }, ico('plus'), t('Adicionar outra')),
    ]),
    serverPicker(list),
    h('button.btn.ghost.small.state-danger', { onclick: remove }, ico('trash'), t('Excluir lista'))), 'IPTVKZ');
  if (TV.on) setTimeout(() => focusEl(again), 30);
}

// A rede (operadora) desviou o acesso ao endereço da lista: a mensagem do servidor diz isso (util.js, netError).
// Também quando o aparelho não acha o endereço, mas o DNS público diz que ele existe (util.js, explainDns): é a rede
// escondendo um endereço que existe.
const blockedByNetwork = (msg) => /desviou o acesso|mas esse endereço existe na internet/.test(msg || '');
const hiddenByDns = (msg) => /mas esse endereço existe na internet/.test(msg || '');
// o servidor da lista (sem usuário, senha nem caminho), para mostrar na tela de erro
function listHost(list) {
  const raw = list && (list.type === 'xtream' ? list.server : list.url);
  try { return new URL(/^https?:\/\//i.test(raw) ? raw : 'http://' + raw).host; } catch { return ''; }
}

// Título da tela de erro pelo tipo do problema: a pessoa entende de cara se é a internet dela, o login, o link ou o
// servidor da lista (que costuma voltar sozinho). O texto do servidor, com os detalhes, continua embaixo.
function loadErrorTitle(msg) {
  const m = msg || '';
  if (net.state === 'offline' || navigator.onLine === false) return [t('Sem internet'), t('Confira o Wi-Fi ou o cabo e toque em “Tentar de novo”.'), 'sem-internet'];
  if (/senha inválidos|recusou o acesso|erro 40[13]/.test(m)) return [t('O provedor não aceitou o acesso'), t('Confira o usuário e a senha (ou o link) com o seu provedor e, se mudou algo, edite a lista.'), 'acesso-recusado'];
  // o DNS público diz que o endereço não existe: não adianta conferir letra por letra nem trocar de rede
  if (/não existe mais na internet/.test(m)) return [t('O endereço da lista não existe mais'), t('O domínio pode ter expirado ou mudado. Peça o link atualizado ao seu provedor e edite a lista.'), 'endereco-inexistente'];
  // esta rede não acha o endereço, e não deu para saber se ele existe
  if (/Esta rede não encontrou o endereço/.test(m)) return [t('Endereço da lista não encontrado'), t('Esta rede não encontrou o endereço. Confira se o link está certo; se ele funciona em outro aparelho, teste este em outra rede (os dados do celular, por exemplo).'), 'endereco'];
  if (/endereço não encontrado|não existe \(erro 404\)|página, não uma lista/.test(m)) return [t('Endereço da lista não encontrado'), t('Confira se o link está certo, letra por letra, ou peça o link de novo ao provedor.'), 'endereco'];
  if (/sem espaço para guardar/.test(m)) return [t('Aparelho sem espaço'), t('A lista não coube no aparelho. Libere espaço (apague apps, fotos ou vídeos que não usa) e toque em “Tentar de novo”.'), 'sem-espaco'];
  if (/não respondeu a tempo|Tempo esgotado|caiu no meio|recusou a conexão|está com problema|pedidos demais|sem caminho/.test(m)) return [t('O servidor da lista não respondeu'), t('Costuma ser passageiro. Espere um pouco e tente de novo.'), 'servidor'];
  return [t('Não foi possível carregar a lista'), '', 'lista'];
}

function showError() {
  const list = activeList();
  // Bloqueio da rede: a pessoa tende a culpar o app. A tela diz com todas as letras de onde vem.
  const blocked = blockedByNetwork(lastError);
  // endereço que a rede esconde, que não existe mais ou que esta rede não acha (util.js, explainDns)
  const dnsCase = blocked && hiddenByDns(lastError) || /não existe mais na internet|Esta rede não encontrou o endereço/.test(lastError || '');
  // a tela já explica: o aviso do topo, igual, sai enquanto ela está aberta (como na lista vencida)
  document.body.classList.toggle('list-blocked', blocked || dnsCase);
  const dnsHidden = hiddenByDns(lastError);
  // com servidores reservas, o servidor já tentou todos (catalog.js): a frase vai junto do endereço
  const triedNote = ((lastError || '').match(/(O outro servidor desta conta[^.]*\.|Os outros \d+ servidores desta conta[^.]*\.)/) || [])[0] || '';
  // problema de endereço/servidor nesta rede: vale tentar outro servidor (ou outro link)
  const addressProblem = blocked || dnsCase || /não respondeu a tempo|Tempo esgotado|recusou a conexão|está com problema|sem caminho/.test(lastError || '');
  const [title, hint, code] = blocked ? [dnsHidden ? t('Bloqueada pela rede') : t('A rede bloqueou esta lista'), ''] : loadErrorTitle(lastError);
  showState(h('div.center-state',
    ico('alert'),
    h('h2', title),
    blocked
      ? h('p', dnsHidden
        // o endereço existe (DNS público), mas a rede deste aparelho não o acha
        ? t('O endereço desta lista existe na internet, mas a rede que este aparelho está usando não o encontra. Isso costuma ser bloqueio da rede ou da operadora, ou problema no DNS do roteador. Não é um problema do IPTVKZ. Em outra rede (os dados do celular, por exemplo) o resultado pode ser outro; consulte o provedor da lista para mais informações.')
        : t('O endereço desta lista foi bloqueado pela rede ou pela operadora que você está usando agora, e por isso ela não funciona aqui. Não é um problema do IPTVKZ. Consulte o provedor da lista para mais informações e para saber se o acesso é permitido.'))
      : h('p', hint || tr(lastError)),
    // detalhe embaixo: nos casos de endereço, só o endereço (o texto já está em cima); nos outros, a mensagem do servidor
    dnsCase ? h('p.faint', { style: { fontSize: '12px' } }, t('Endereço: {0}', { 0: listHost(list) || '-' }), triedNote ? ` · ${tr(triedNote)}` : '')
      : blocked || hint ? h('p.faint', { style: { fontSize: '12px' } }, tr(lastError)) : null,
    stateActions(h('button.btn.primary', { onclick: () => loadActive(true) }, ico('refresh'), t('Tentar de novo')), [
      // o endereço não funciona nesta rede (bloqueado, não encontrado, fora do ar): outro servidor ou outro link
      addressProblem ? otherAddressButton(list) : null,
      // M3U: "Outro link" já é o Editar
      list && !(addressProblem && list.type !== 'xtream' && list.source !== 'file') ? h('button.btn', { onclick: () => ctx.editList(list) }, ico('edit'), t('Editar lista')) : null,
      S.lists.length > 1 ? h('button.btn', { onclick: () => ctx.navigate('#/settings') }, ico('settings'), t('Trocar de lista')) : null,
      // bloqueio da rede não é falha do app: não pede relato
      blocked ? null : reportButton({ area: 'lista', momento: 'carregar', erro: code }),
    ]),
    serverPicker(list)), 'IPTVKZ');
}

// ---------- carregamento de listas ----------

let loadToken = 0;
let showLoading = null;

let lastLoad = null; // quanto a lista levou para carregar (modo de depuração)

async function loadActive(force = false, { newList = false } = {}) {
  const list = activeList();
  checkListStatus();
  if (!list) {
    clearCatalog();
    renderListSwitch();
    return route();
  }
  appState = 'loading';
  renderNav();
  const token = ++loadToken;
  // o texto acompanha o andamento que o servidor informa (baixando X MB, organizando)
  const stText = h('span', t('Carregando {name}...', { name: list.name }));
  const stHint = h('span.faint', force ? t('Listas grandes podem levar alguns minutos.') : '');
  const stBar = h('div.load-bar.hidden', h('i'));
  showLoading = () => {
    const posters = ['movies', 'series', 'mylist', 'favorites', 'history'].includes(parseHash().name);
    showState(h('div.page.sk-page',
      h('div.sk-status', h('div.spinner.small'), stText, stHint), stBar,
      posters ? h('div.poster-grid', skPosters(18)) : h('div.ch-grid', skChannels(24))), 'IPTVKZ');
  };
  if (parseHash().name === 'settings') route();
  else showLoading();
  const progTimer = setInterval(async () => {
    let p = null;
    try { p = (await catalogStatus(list.id)).progress; } catch {}
    if (!p || token !== loadToken) return;
    const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace('.', ',');
    if (p.phase === 'build') {
      stText.textContent = t('Organizando canais, filmes e séries de {name}...', { name: list.name });
      stBar.classList.add('hidden');
    } else if (p.got > 0) {
      // 'read': lista de arquivo, lida do aparelho; 'download': baixando do provedor
      const verb = p.phase === 'read' ? t('Lendo') : t('Baixando');
      stText.textContent = p.total ? t('{verb} {name}: {2} de {3} MB', { verb, name: list.name, 2: mb(p.got), 3: mb(p.total) }) : `${verb} ${list.name}: ${mb(p.got)} MB`;
      if (p.total) {
        stBar.classList.remove('hidden');
        stBar.firstChild.style.transform = `scaleX(${Math.min(1, p.got / p.total)})`;
      }
    } else stText.textContent = t('Conectando ao provedor de {name}...', { name: list.name });
    // demorou: é o provedor, e só a primeira vez é assim
    if (p.secs >= 8) stHint.textContent = t('Listas grandes demoram na primeira vez; depois a lista abre na hora.');
  }, 1000);
  try {
    const t0 = performance.now();
    let r;
    try { r = await loadCatalog(list.id, { force, first: firstSection() }); } finally { clearInterval(progTimer); }
    lastLoad = { ms: Math.round(performance.now() - t0), at: Date.now() };
    if (token !== loadToken) return; // trocou ou excluiu a lista enquanto carregava
    appState = 'ready';
    // lista nova sem canais (só filmes e séries): abre em Filmes (ou Séries), não num Ao vivo vazio
    if (newList && r.counts && !r.counts.live && parseHash().name === 'live') {
      history.replaceState(null, '', r.counts.movies ? '#/movies' : r.counts.series ? '#/series' : '#/live');
    }
    // a busca e as contagens da barra esperam as outras seções, que continuam chegando por trás
    r.rest.then(() => { if (token === loadToken) { warmSearch(); renderNav(); } }, () => {});
    // não deu para atualizar: a versão guardada continua valendo
    if (r.warning) toast(tr(r.warning), 'error', 9000);
    if (r.shrunk) askShrunk(list, r.shrunk);
    renderListSwitch();
    if (current && current.name === 'settings' && parseHash().name === 'settings') renderNav(); // quem está em Configurações não perde o lugar
    else { current = null; route(); }
    if (r.refreshing) watchRefresh(list.id);
  } catch (e) {
    if (token !== loadToken) return;
    appState = 'error';
    lastError = e.message;
    renderNav();
    if (!current || current.name !== 'settings') route();
  }
}

// A última atualização trouxe bem menos itens que antes: a nova já vale, mas a pessoa pode voltar à anterior.
// Fechar sem escolher deixa para depois (pergunta de novo na próxima abertura).
async function askShrunk(list, s) {
  const n = (x) => Number(x).toLocaleString(locale());
  const v = await confirmDialog(t('A lista ficou bem menor'),
    t('“{name}” veio com {1} itens; antes tinha {2}. Pode ser uma mudança do seu provedor (plano ou conteúdo) ou um problema passageiro dele.', { name: list.name, 1: n(s.after), 2: n(s.before) }),
    t('Voltar à anterior'), false, t('Manter a nova'));
  if (v === null) return;
  try {
    await api(`/api/catalog/shrunk?list=${encodeURIComponent(list.id)}&back=${v ? 1 : 0}`, { method: 'POST' });
  } catch (e) {
    return toast(tr(e.message), 'error');
  }
  if (v) {
    await loadActive();
    toast(t('A versão anterior da lista voltou.'), 'ok');
  }
}

function watchRefresh(listId) {
  clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    try {
      const st = await catalogStatus(listId);
      if (st.refreshing) return;
      clearInterval(pollTimer);
      pollTimer = null;
      if (C() && C().listId === listId && st.updatedAt && st.updatedAt > C().updatedAt) {
        // com a pessoa usando a lista, só troca quando todas as seções chegarem
        const nr = await loadCatalog(listId, { first: firstSection(), whole: true });
        if (nr.shrunk && activeList()) askShrunk(activeList(), nr.shrunk);
        warmSearch();
        const playing = isOverlayOpen() || (current && current.name === 'live' && parseHash().params.get('ch'));
        if (!playing) { current = null; route(); }
        toast(t('Lista atualizada'), 'ok');
      }
      renderNav();
    } catch {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }, 8000);
  renderNav();
}

async function useList(id) {
  setSetting('activeList', id);
  await saveNow('settings').catch(() => {});
  if (location.hash.startsWith('#/settings')) {
    // continua nas configurações, mas com a nova lista
  } else history.replaceState(null, '', '#/live');
  await loadActive();
}

async function refreshList(id) {
  if (id !== activeList()?.id) {
    setSetting('activeList', id);
    await saveNow('settings').catch(() => {});
  }
  await loadActive(true);
  if (appState === 'ready') toast(t('Lista atualizada'), 'ok');
}

// Chamado pelo formulário depois de salvar: torna a lista ativa e carrega (com a tela de progresso).
async function onListSaved(list) {
  const isNew = !C() || C().listId !== list.id;
  S.settings.activeList = list.id;
  await saveNow('settings').catch(() => {});
  renderListSwitch();
  // Lista nova (inclusive a que chegou pelo celular): sai de Configurações e vai para o conteúdo, que aparece
  // assim que carregar. Editar a lista em uso deixa a pessoa onde estava.
  if (isNew) history.replaceState(null, '', '#/live');
  await loadActive(true, { newList: isNew });
}

async function deleteList(id) {
  await api(`/api/list?list=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
  S.lists = S.lists.filter((l) => l.id !== id);
  for (const k of ['favorites', 'recents', 'progress', 'catPrefs']) {
    delete S[k][id];
    save(k);
  }
  await saveNow('lists');
  const wasActive = S.settings.activeList === id || !C() || C().listId === id;
  if (wasActive) {
    S.settings.activeList = S.lists[0]?.id || null;
    await saveNow('settings');
    clearCatalog();
    renderListSwitch();
    if (S.lists.length) await loadActive();
    else { current = null; route(); }
  } else {
    current = null;
    route();
  }
  toast(t('Lista excluída'));
}

// ---------- busca e teclado ----------

const search = $('#globalSearch');
$('.search .ico').innerHTML = icon('search');
$('#topSettings .ico').innerHTML = icon('settings');
// textos fixos do index.html (vêm em português)
search.placeholder = t('Buscar canais, filmes e séries  ( / )');
$('#topSettings').title = t('Configurações');
$('#topSettings').setAttribute('aria-label', t('Configurações'));
if ($('#viewSwitch')) $('#viewSwitch').setAttribute('aria-label', t('Visualização'));

// Seletor de visualização ao lado da busca (Clássica / Streaming). Botões comuns: clique, toque ou OK do controle.
function renderViewSwitch() {
  const mode = viewMode();
  const box = $('#viewSwitch');
  if (!box) return; // index.html antigo em cache: sem seletor, mas o app abre normal
  box.replaceChildren(...VIEW_MODES.map((m) =>
    h('button.vs-btn' + (m.id === mode ? '.on' : ''), {
      type: 'button', title: m.label, 'aria-label': m.label, role: 'radio', 'aria-checked': String(m.id === mode),
      onclick: () => setViewMode(m.id),
    }, ico(m.icon))));
}
applyViewMode();
applyTheme(); // cor e fundo escolhidos neste aparelho (IPTVKZ+)
renderViewSwitch();
window.addEventListener('iptvkz:view', () => {
  renderViewSwitch();
  const keep = document.activeElement && document.activeElement.closest && document.activeElement.closest('#viewSwitch');
  unmount();
  route();
  // quem trocou pelo controle continua no seletor, no botão escolhido
  if (keep && (TV.on || KB.on)) setTimeout(() => focusEl($('#viewSwitch .vs-btn.on')), 60); // depois do foco automático da rota (30ms)
});
initSearchBox(search, ctx, debounce);
search.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    search.value = '';
    search.blur();
  }
});

const TOP_LEVEL = new Set(['live', 'movies', 'series', 'guide', 'mylist', 'favorites', 'history', 'settings']);

// Voltar: menu do player > modal > filme/episódio > tela atual > página anterior (TV).
function handleBack(e) {
  const listMenu = $('#listSwitch .list-menu:not(.hidden)');
  if (listMenu) {
    listMenu.classList.add('hidden');
    if (TV.on) focusEl($('#listSwitch .list-btn'));
    return true;
  }
  if (popOpen) {
    setPop(false);
    return true;
  }
  if (document.fullscreenElement && e.key === 'Escape') return false; // o navegador sai da tela cheia
  const menu = document.querySelector('.pmenu:not(.hidden)');
  if (menu) {
    menu.classList.add('hidden');
    const gear = menu.parentElement.querySelector('.pbtn[data-btn="audioLang"]');
    if (TV.on && gear) gear.focus();
    return true;
  }
  if (closeTopModal()) return true;
  // canal ao vivo em tela cheia (app Android): Voltar só sai da tela cheia, e o celular volta a ficar em pé
  // com a lista de canais embaixo
  const fs = document.querySelector('.player.pseudo-fs');
  if (fs && fs._player && fs._player.opts.live) {
    fs._player.toggleFullscreen();
    return true;
  }
  if (overlayKey({ key: 'Escape', type: 'back' })) return true;
  if (current && current.key && current.key({ key: 'Escape', type: 'back', keyCode: e.keyCode })) return true;
  if (TV.on && e.key !== 'Escape') {
    // Sempre da direita para a esquerda: detalhe > listagem > categorias > menu > sair.
    if (!TOP_LEVEL.has(parseHash().name)) {
      restoreNext = true;
      history.back();
      return true;
    }
    const a = document.activeElement;
    if (!a || !a.closest('.sidebar')) {
      const inCats = a && a.closest('.cats');
      focusEl((!inCats && view.querySelector('.cats .cat-item.on')) || $('#nav a.active') || $('#nav a'));
      return true;
    }
    // sem para onde voltar: pergunta antes de sair
    confirmDialog(t('Sair do IPTVKZ?'), t('O aplicativo será fechado nesta TV.'), t('Sair')).then((yes) => { if (yes) { flushSaves(); exitApp(); } });
    return true;
  }
  // App Android no celular: Voltar refaz o caminho de telas; sem nada para voltar, um segundo Voltar fecha o app
  // (como nos apps Android)
  if (window.IPTVKZAndroid && e.key !== 'Escape') {
    if (navDepth > 0) {
      backing = true;
      restoreNext = true;
      history.back();
      return true;
    }
    if (!TOP_LEVEL.has(parseHash().name)) {
      location.hash = '#/';
      return true;
    }
    if (Date.now() - exitArmed < 2500) {
      flushSaves();
      exitApp();
      return true;
    }
    exitArmed = Date.now();
    toast(t('Toque em Voltar de novo para sair'), 'info', 2500);
    return true;
  }
  return false;
}

// Quantas telas dá para voltar (para o Voltar do celular saber quando não há mais para onde ir)
let navDepth = 0;
let backing = false;
let exitArmed = 0;
window.addEventListener('hashchange', () => {
  if (backing) { backing = false; navDepth = Math.max(0, navDepth - 1); } else navDepth++;
});

document.addEventListener('keydown', (e) => {
  const ev = { key: normKey(e), keyCode: e.keyCode, type: e.type };
  const t = e.target;
  const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  // PC: setas (fora de campos) ou Tab ligam o modo teclado, igual ao controle da TV
  if (!e.ctrlKey && !e.altKey && !e.metaKey && (ev.key === 'Tab' || (DIRS[ev.key] && !typing))) setKbNav(true);
  if (TV.on || KB.on) setTimeout(() => syncFocus(), 0);
  if (TV.on && !document.hasFocus()) window.focus();
  if (isBack(e) && !(typing && ev.key === 'Escape')) {
    if (handleBack(e)) e.preventDefault();
    return;
  }
  if (document.querySelector('.modal-back:not(.closing)')) {
    if ((TV.on || (KB.on && !typing)) && DIRS[ev.key] && !(typing && !t.readOnly && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight'))) {
      if (move(DIRS[ev.key])) e.preventDefault();
    }
    if (TV.on && ev.key === 'Enter' && document.activeElement && !typing && document.activeElement.tagName === 'BUTTON') {
      e.preventDefault();
      document.activeElement.click();
    }
    return;
  }
  if (overlayKey(ev)) { e.preventDefault(); return; }
  if (typing || (t && t.tagName === 'SELECT' && !TV.on)) {
    // na TV, as setas saem do campo de texto (←/→ só se ele não estiver editável)
    if (TV.on && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown' || (DIRS[ev.key] && t.readOnly)) && move(DIRS[ev.key])) e.preventDefault();
    return;
  }
  if (ev.key === '/') {
    e.preventDefault();
    search.focus();
    search.select();
    return;
  }
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (current && current.key && current.key(ev)) { e.preventDefault(); return; }
  if (TV.on || KB.on) {
    if (DIRS[ev.key]) {
      // nada focado ainda (PC): a primeira seta começa no primeiro cartão visível
      if (!document.activeElement || document.activeElement === document.body) { e.preventDefault(); focusFirst(); return; }
      if (move(DIRS[ev.key])) e.preventDefault();
      return;
    }
    if (ev.key === 'Enter' && document.activeElement && document.activeElement !== document.body && (TV.on ? !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName) : !isNative(document.activeElement))) {
      e.preventDefault();
      document.activeElement.click();
    }
  }
});

window.addEventListener('hashchange', route);
window.addEventListener('iptvkz:counts', debounce(() => renderNav(), 200));
// uma seção da lista chegou por trás: as contagens da barra (favoritos, salvos) passam a incluir ela
onSection(debounce(() => renderNav(), 200));
window.addEventListener('pagehide', flushSaves);
startLifeline();
setInterval(() => { if (S.lists.length && !document.hidden) checkListStatus(); }, STATUS_EVERY);
// as outras listas: uma por minuto no máximo, cada uma a cada 12 min (a primeira, um pouco depois de abrir)
setTimeout(() => { checkOtherLists(); setInterval(checkOtherLists, 60 * 1000); }, 20 * 1000);
// vídeo tocando: avisa o servidor que o app está em uso (ele não prepara outras listas enquanto isso)
setInterval(() => { if (isPlaying()) fetch('/api/ping?uso=1', { cache: 'no-store' }).catch(() => {}); }, 60 * 1000);
// App Android: avisa o servidor se está no Wi-Fi (ele só prepara as outras listas por trás no Wi-Fi). Não conta
// como uso do app.
function sendNetwork() {
  const n = window.IPTVKZAndroid;
  let type = '';
  try { type = n && n.networkType ? n.networkType() : ''; } catch {}
  if (type) fetch(`/api/ping?rede=${type}`, { cache: 'no-store' }).catch(() => {});
}
if (window.IPTVKZAndroid) { sendNetwork(); setInterval(sendNetwork, 2 * 60 * 1000); }
setInterval(() => { if (!document.hidden) checkNet(); }, NET_EVERY);
window.addEventListener('focus', refreshIfStale);
document.addEventListener('visibilitychange', refreshIfStale);
window.addEventListener('online', () => checkNet());
window.addEventListener('offline', () => checkNet());
setInterval(() => { if (appState === 'ready') renderNav(); }, 60000);

// ---------- início ----------

// Splash: fica no mínimo o tempo de ser vista e nunca prende o app por muito tempo.
const SPLASH_MIN = 1400;
const splashStart = Date.now();
function hideSplash() {
  const el = $('#splash');
  if (!el || el.classList.contains('out') || el.dataset.leaving) return;
  el.dataset.leaving = '1';
  let done = false;
  const fade = () => {
    if (done) return;
    done = true;
    el.classList.add('out');
    if (TV.on) {
      // o navegador da TV começa com o foco nele mesmo: pede o foco para a página
      window.focus();
      if (!document.activeElement || document.activeElement === document.body) focusFirst();
    }
    setTimeout(() => el.remove(), 800);
  };
  // Espera a tela montar: em TVs, começar o fade com o processador ocupado faz ele nem aparecer.
  const settle = Math.max(TV.on ? 500 : 0, SPLASH_MIN - (Date.now() - splashStart));
  setTimeout(() => {
    requestAnimationFrame(() => requestAnimationFrame(fade));
    setTimeout(fade, 400); // se a janela estiver em segundo plano
  }, settle);
}

// Abertura sem internet: tela no estilo da de boas-vindas, que tenta de novo sozinha (a cada 5 s e quando o
// sistema avisa que a rede voltou). Servidor sem resposta não conta como sem internet: esse erro tem tela própria.
async function hasInternet() {
  try {
    return (await api('/api/net')).online !== false;
  } catch {
    return true;
  }
}

async function waitForInternet() {
  if (await hasInternet()) return;
  await new Promise((resolve) => {
    let timer = null;
    let busy = false;
    const note = h('p.faint', t('Tentando de novo a cada 5 segundos.'));
    const btn = h('button.btn.primary.big', { style: { marginTop: '10px' }, onclick: () => tryAgain() }, ico('refresh'), t('Tentar de novo'));
    const done = () => {
      clearInterval(timer);
      window.removeEventListener('online', tryAgain);
      resolve();
    };
    async function tryAgain() {
      if (busy) return;
      busy = true;
      note.textContent = t('Verificando a conexão...');
      const ok = await hasInternet();
      busy = false;
      if (ok) return done();
      note.textContent = t('Ainda sem internet. Tentando de novo a cada 5 segundos.');
    }
    showState(h('div.center-state.welcome.offline',
      h('img.logo-big', { src: '/img/icon-256.webp', alt: '' }),
      h('h2', t('Sem internet')),
      h('p', t('O IPTVKZ precisa de internet para carregar a lista e os vídeos. Confira o Wi-Fi ou o cabo do aparelho; o app continua assim que a conexão voltar.')),
      btn, note), 'IPTVKZ');
    hideSplash();
    if (TV.on || KB.on) setTimeout(() => focusEl(btn), 30);
    timer = setInterval(tryAgain, 5000);
    window.addEventListener('online', tryAgain);
  });
}

// Modo de depuração: o que importa na tela atual (lista, catálogo, quanto há desenhado)
let diagInfo = null; // /api/diag: memória do servidor e a última leitura do catálogo a frio
let diagAt = 0;
debugSection('app', () => {
  const c = C();
  const rows = [];
  const route = parseHash().name;
  if (c) {
    const n = (x) => x.toLocaleString(locale());
    rows.push([t('Lista'), t('{0} · {1} canais · {2} filmes · {3} séries', { 0: (activeList() || {}).name || '—', 1: n(c.live.items.length), 2: n(c.movies.items.length), 3: n(c.series.items.length) }), '',
      lastLoad ? t('carregou em {0} ms', { 0: n(lastLoad.ms) }) : '', tone(lastLoad && lastLoad.ms, 3000, 10000)]);
    // última vez que a lista veio do provedor: quanto levou o download e qual pedido foi o mais lento
    const tm = c.timing;
    if (tm && tm.download != null) {
      const sec = (ms) => `${(ms / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 })} s`;
      const slow = Object.entries(tm).filter(([k, v]) => typeof v === 'number' && !['total', 'download', 'login', 'MB', 'memMB', 'travadoMs', 'montar', 'converter'].includes(k)).sort((a, b) => b[1] - a[1])[0];
      rows.push([t('Baixar lista'), t('{0} do provedor{1}{2}', { 0: sec(tm.download), 1: tm.parallel === false ? t(' (pouca memória: em partes)') : '', 2: tm.MB ? ` · ${n(tm.MB)} MB` : '' }), tone(tm.download, 8000, 25000),
        slow ? t('mais lento: {0} {1}', { 0: slow[0].replace(/_/g, ' '), 1: sec(slow[1]) }) : '', tone(slow && slow[1], 5000, 15000)]);
    }
    // a última montagem desta lista no aparelho: quanto levou, memória e quanto o servidor ficou sem responder
    if (tm && (tm.montar != null || tm.converter != null)) {
      const sec = (ms) => `${(ms / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 })} s`;
      rows.push([t('Montar lista'), [tm.montar != null ? t('{0} montar', { 0: sec(tm.montar) }) : '', tm.converter != null ? t('{0} converter', { 0: sec(tm.converter) }) : ''].filter(Boolean).join(' · '), tone((tm.montar || 0) + (tm.converter || 0), 5000, 20000),
        tm.memMB ? t('pico {0} MB · servidor parado {1}', { 0: n(tm.memMB), 1: sec(tm.travadoMs || 0) }) : '', tone(tm.travadoMs, 1000, 4000)]);
    }
    // servidor agora (medido a cada 5 s com o modo de depuração aberto)
    if (Date.now() - diagAt > 5000) {
      diagAt = Date.now();
      api('/api/diag').then((d) => { diagInfo = d; }, () => {});
    }
    if (diagInfo) {
      const cold = diagInfo.coldRead && diagInfo.coldRead.listId === c.listId ? diagInfo.coldRead : null;
      rows.push([t('Servidor'), t('{0} MB de memória', { 0: n(diagInfo.memMB) }), tone(diagInfo.memMB, 500, 900),
        cold ? t('abrir com o app fechado: {0} ms', { 0: n(cold.ms) }) : '', tone(cold && cold.ms, 1000, 4000)]);
    }
  } else rows.push([t('Lista'), appState === 'loading' ? 'carregando...' : appState === 'error' ? t('erro ao carregar') : 'nenhuma', appState === 'error' ? 'bad' : '']);
  const nodes = document.getElementsByTagName('*').length;
  const imgs = [...document.images];
  const pending = imgs.filter((i) => !i.complete).length;
  rows.push([t('Tela'), `${route} · ${document.querySelectorAll('#view .poster, #view .ch-card, #view .ep').length} itens`, '',
    `${nodes.toLocaleString(locale())} elementos · ${imgs.length} imagens${pending ? ` (${pending} carregando)` : ''}`, tone(nodes, 3000, 8000)]);
  return rows;
});

(async function boot() {
  setTimeout(hideSplash, 15000);
  detectTv();
  // o atalho "/" da busca só existe com teclado: na TV (e no app Android, que liga o modo TV) e no celular, sem ele
  if (TV.on || window.matchMedia('(hover: none) and (pointer: coarse)').matches) search.placeholder = t('Buscar canais, filmes e séries');
  initKeyDebug();
  document.addEventListener('focusin', () => { if (TV.on || KB.on) syncFocus(); });
  // PC: usar o mouse desliga o modo teclado (o pequeno limite ignora o "movimento" que a rolagem simula)
  document.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') setKbNav(false); }, true);
  document.addEventListener('mousemove', (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 3) setKbNav(false); }, { passive: true });
  initTvKeyboard();
  initSmoothScroll();
  applyDebug();
  window.addEventListener('resize', applyTv);
  try {
    await loadState();
  } catch (e) {
    showState(h('div.center-state', h('h2', t('Servidor indisponível')), h('p', t('Abra o IPTVKZ pelo atalho da área de trabalho (ou rode “npm start”).'))), 'IPTVKZ');
    hideSplash();
    return;
  }
  if (!termsAccepted()) hideSplash(); // os termos precisam aparecer
  await ensureTerms();
  await waitForInternet(); // sem internet nada carrega: avisa na tela e segue sozinho quando ela voltar
  checkNet();
  renderListSwitch();
  if (!S.lists.length) {
    route();
    hideSplash();
    return;
  }
  await loadActive();
  hideSplash();
})();
