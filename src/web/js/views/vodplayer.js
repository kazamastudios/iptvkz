// Player de filmes/episódios em tela cheia na janela, com progresso e próximo episódio.
import { t, tr } from '../core/i18n.js';
import { h, toast } from '../core/util.js';
import { Player } from '../player/player.js';
import { setProgress, getProgress, setSetting, versionNames } from '../core/store.js';
import { TV, focusFirst } from '../tv/tv.js';
import { cardName } from './vod.js';

let active = null; // { player, el, close }

export function isOverlayOpen() {
  return !!active;
}

export function overlayKey(e) {
  if (!active) return false;
  if (e.key === 'Escape' && !document.fullscreenElement) {
    active.close();
    return true;
  }
  return active.player.handleKey(e);
}

function open({ title, versions, version, startAt, duration, onTime, next, onNext, onVersion, onClose }) {
  if (active) active.close(true);
  const el = h('div.vod-overlay');
  document.getElementById('overlayRoot').append(el);
  // a página de trás não rola enquanto o player está aberto (css/app.css: html.player-open)
  document.documentElement.classList.add('player-open');
  const state = { closed: false };
  const prevFocus = document.activeElement;
  if (prevFocus && prevFocus.blur) prevFocus.blur();
  const close = (silent) => {
    if (state.closed) return;
    state.closed = true;
    player.destroy({ keepFs: silent }); // silent: o próximo episódio (ou outra versão) entra no lugar
    el.remove();
    document.documentElement.classList.remove('player-open');
    if (active && active.el === el) active = null;
    if (!silent && onClose) onClose();
    if (!silent && TV.on) {
      if (prevFocus && document.contains(prevFocus)) prevFocus.focus({ preventScroll: true });
      else if (!document.activeElement || document.activeElement === document.body) focusFirst();
    }
  };
  const player = new Player(el, {
    live: false,
    title,
    onBack: () => close(),
    onEnded: () => close(),
    onTime,
    next,
    onNext,
    versions,
    version: version.label,
    onVersion,
  });
  active = { player, el, close };
  player.load({ url: version.url, title, startAt, duration });
  return active;
}

function resumePoint(id) {
  const p = getProgress(id);
  return p && p.t > 1 && (!p.d || p.t / p.d < 0.95) ? p.t : 0;
}

// duração guardada no progresso: a barra do player já nasce preenchida até o ponto salvo
const savedDuration = (id) => (getProgress(id) || {}).d || 0;

export function playMovie(movie, version, { fromStart = false, onClose } = {}) {
  const startAt = fromStart ? 0 : resumePoint(movie.id);
  open({
    title: cardName(movie) + (movie.versions.length > 1 ? ` · ${versionNames(movie.versions)[version.label]}` : ''),
    versions: movie.versions,
    version,
    startAt,
    duration: savedDuration(movie.id),
    onTime: (t, d) => setProgress(movie.id, { kind: 'movie', t, d }),
    onVersion: (label, t) => {
      setSetting('versionPref', label);
      const v = movie.versions.find((x) => x.label === label);
      setProgress(movie.id, { kind: 'movie', t, d: getProgress(movie.id)?.d || 0 });
      playMovie(movie, v, { onClose });
    },
    onClose,
  });
}

// seasons: [{num, eps:[{id,num,title,versions}]}]
// serieVersions + switchVersion: versões no nível da série (Xtream); o menu do player troca entre elas.
export function playEpisode(serie, seasons, seasonNum, epId, { versionLabel, serieVersions, switchVersion, fromStart = false, onClose } = {}) {
  const flat = [];
  for (const s of seasons) for (const ep of s.eps) flat.push({ season: s.num, ep });
  const idx = flat.findIndex((x) => x.ep.id === epId && x.season === seasonNum);
  if (idx < 0) return;
  const { ep, season } = flat[idx];
  const version = ep.versions.find((v) => v.label === versionLabel) || ep.versions[0];
  const nxt = flat[idx + 1];
  const label = (s, e) => t('T{season}:E{num}', { season: s, num: e.num });
  const title = `${cardName(serie)} · ${label(season, ep)} · ${ep.title}`;

  const more = { serieVersions, switchVersion, onClose };
  const bySerie = !!(switchVersion && serieVersions && serieVersions.length > 1);
  setProgress('s:' + serie.id, { kind: 'serie-last', ep: ep.id, season, num: ep.num, title: ep.title, version: versionLabel });
  open({
    title,
    versions: bySerie ? serieVersions.map((label) => ({ label })) : ep.versions,
    version: bySerie ? { ...version, label: versionLabel } : version,
    startAt: fromStart ? 0 : resumePoint(ep.id),
    duration: savedDuration(ep.id),
    onTime: (t, d) => {
      setProgress(ep.id, { kind: 'ep', t, d });
      setProgress('s:' + serie.id, { kind: 'serie-last', ep: ep.id, season, num: ep.num, title: ep.title, version: versionLabel, done: !nxt && t / d >= 0.95 });
    },
    next: nxt ? { title: `${label(nxt.season, nxt.ep)} · ${nxt.ep.title}` } : null,
    onNext: () => nxt && playEpisode(serie, seasons, nxt.season, nxt.ep.id, { ...more, versionLabel, fromStart: true }),
    onVersion: async (lbl, pos) => {
      const d = getProgress(ep.id)?.d || 0;
      setProgress(ep.id, { kind: 'ep', t: pos, d });
      if (!bySerie) {
        setSetting('versionPref', lbl);
        playEpisode(serie, seasons, season, ep.id, { ...more, versionLabel: lbl });
        return;
      }
      // outra série no servidor: o mesmo episódio (temporada e número) na lista da outra versão
      let other;
      try { other = await switchVersion(lbl); } catch (e) { toast(t('Não foi possível abrir a versão: ') + tr(e.message), 'error'); return; }
      if (!active || active.el !== mine.el) return; // fechou o player enquanto carregava
      const same = (other.find((s) => s.num === season) || { eps: [] }).eps.find((e) => e.num === ep.num);
      if (!same) { toast(t('T{season}:E{num} não existe em {lbl}.', { season, num: ep.num, lbl }), 'error'); return; }
      setProgress(same.id, { kind: 'ep', t: pos, d });
      playEpisode(serie, other, season, same.id, { ...more, versionLabel: lbl });
    },
    onClose,
  });
  const mine = active;
}
