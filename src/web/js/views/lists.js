// Formulário de lista (M3U link / arquivo / Xtream) e tela de boas-vindas.
import { t, locale, tr } from '../core/i18n.js';
import { h, ico, modal, uid, toast, confirmDialog, loadQrLib } from '../core/util.js';
import { S, saveNow, api } from '../core/store.js';
import { TV, focusEl } from '../tv/tv.js';
import { theme } from '../core/theme.js';

// TV: QR Code para preencher a lista (ou restaurar um backup) pelo celular. Sem suporte neste aparelho, não aparece nada.
function pairingBox(onList, onRestore, onReady) {
  const box = h('div.pair-box.hidden');
  let stopped = false;
  let token = null;
  let timer = null;
  const poll = async () => {
    if (stopped) return;
    const r = await api(`/api/pair/status?token=${token}`).catch(() => null);
    if (stopped) return;
    if (r && r.list) { token = null; onList(r.list); return; }
    if (r && r.restore) { const t = token; token = null; onRestore(r.restore, t); return; }
    timer = setTimeout(poll, 2000);
  };
  (async () => {
    const native = window.IPTVKZAndroid;
    const address = native && native.lanAddress ? native.lanAddress() : undefined;
    const r = await api('/api/pair/start', { method: 'POST', body: JSON.stringify({ address, accent: theme().accent }) }).catch(() => null);
    if (stopped || !r || !r.available) return;
    token = r.token;
    await loadQrLib();
    if (stopped) return;
    const qr = window.qrcode(0, 'M');
    qr.addData(r.url);
    qr.make();
    box.replaceChildren(
      h('img.pair-qr', { src: qr.createDataURL(6, 3), alt: t('QR Code para adicionar a lista pelo celular') }),
      h('div', h('b', TV.on ? t('Mais rápido pelo celular') : t('Ou mande pelo celular')), h('p.muted', t('Escaneie com a câmera, no mesmo Wi-Fi {0}, e preencha a lista por lá. Uma lista baixada no celular entra por “Lista IPTVKZ”.', { 0: TV.on ? t('da TV') : t('deste computador') }))));
    box.classList.remove('hidden');
    if (onReady) onReady();
    poll();
  })().catch(() => {});
  return {
    el: box,
    stop() {
      stopped = true;
      clearTimeout(timer);
      if (token) api('/api/pair/end', { method: 'POST', body: JSON.stringify({ token }) }).catch(() => {});
    },
  };
}

// App da TV (Android TV ou LG): sem seletor de arquivos nem downloads.
// Começo de um arquivo escolhido (2 KB), como texto latin1 (bytes), para conferir o tipo antes de enviar.
function headOf(file) {
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => resolve('');
    r.readAsBinaryString(file.slice(0, 2048));
  });
}

// Igual a m3uFileProblem do servidor (src/server/util.js): o erro aparece na hora em que o arquivo é escolhido.
function m3uFileProblem(head) {
  const h = String(head || '').replace(/^(\uFEFF|\u00EF\u00BB\u00BF)/, '');
  if (!h.trim()) return t('O arquivo está vazio.');
  if (/\u0000/.test(h) || /^(PK\u0003\u0004|MZ|%PDF|\u007FELF|\u0089PNG|GIF8|\u00FF\u00D8)/.test(h) || /^[^]{4}ftyp/.test(h)) {
    return t('Esse arquivo não é uma lista: parece um app, um vídeo, uma imagem ou um documento. Escolha o arquivo .m3u que o provedor mandou.');
  }
  if (/^\s*</.test(h)) return t('Esse arquivo é uma página da internet, não uma lista M3U. Escolha o arquivo .m3u que o provedor mandou.');
  if (!/^\s*(#EXTM3U|#EXTINF|#EXTGRP|(https?|rtmp|rtsp|udp|rtp):\/\/)/i.test(h) && !/^#EXTINF/im.test(h)) {
    return t('Esse arquivo não é uma lista M3U. Escolha o arquivo .m3u que o provedor mandou.');
  }
  return null;
}

// App do celular Android: o mesmo app da Android TV, que lá se identifica com "SmartTV" no navegador.
const androidApp = () => !!window.IPTVKZAndroid;
const androidPhoneApp = () => androidApp() && !/SmartTV/.test(navigator.userAgent);
// Aparelho que não abre o seletor de arquivos (o arquivo vem pelo celular, no QR Code): TV LG, Android TV e
// APKs antigos do celular, sem o seletor (canPickFiles).
const nativeTvApp = () => !!(window.webOSSystem || window.PalmSystem ||
  (androidApp() && !(androidPhoneApp() && window.IPTVKZAndroid.canPickFiles && window.IPTVKZAndroid.canPickFiles())));
// O próprio aparelho é o celular: QR Code não serve (seria escanear a si mesmo).
// Celular com um APK antigo (sem o seletor de arquivos): não há QR Code para indicar, só atualizar o app.
const OLD_APP = t('Este app ainda não abre arquivos no celular: atualize o IPTVKZ (Configurações) e tente de novo.');
const isPhoneDevice = () => !TV.on && (androidPhoneApp() || window.matchMedia('(hover: none) and (pointer: coarse)').matches);

// Baixa o arquivo da lista direto no aparelho (computador, celular, navegador).
export function downloadList(list) {
  const path = `/api/list-export?list=${encodeURIComponent(list.id)}`;
  const native = window.IPTVKZAndroid;
  if (native) {
    // App Android: o WebView não salva downloads. O app abre o "Salvar como" e grava o arquivo.
    if (!native.saveFile) return toast(t('Atualize o IPTVKZ para baixar a lista neste aparelho.'), 'error');
    const slug = String(list.name || 'lista').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'lista';
    window.__iptvkzSaved = (ok) => {
      window.__iptvkzSaved = null;
      if (ok === true) toast(t('Lista salva. Em outro aparelho, use “Adicionar lista” › “Lista IPTVKZ”.'), 'ok', 6000);
      else if (ok === false) toast(t('Não foi possível salvar o arquivo da lista.'), 'error');
    };
    native.saveFile(location.origin + path, `iptvkz-lista-${slug}.json`);
    return;
  }
  h('a', { href: path, download: '' }).click();
}

// Resumo do arquivo de lista baixada, mostrado antes de carregar.
// replacing: nome da lista que o arquivo vai substituir (Editar); sem ele, a lista entra junto com as outras.
function loadText(s, replacing) {
  const names = s.names.join(', ') || (s.lists === 1 ? t('{n} lista', { n: 1 }) : t('{n} listas', { n: s.lists }));
  const vars = {
    names,
    favorites: s.favorites === 1 ? t('{n} favorito', { n: 1 }) : t('{n} favoritos', { n: s.favorites }),
    history: s.history === 1 ? t('{n} item', { n: 1 }) : t('{n} itens', { n: s.history }),
  };
  let text = s.createdAt
    ? t('{names}, baixada em {when}, com {favorites} e {history} no histórico.', { ...vars, when: new Date(s.createdAt).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' }) })
    : t('{names}, baixada, com {favorites} e {history} no histórico.', vars);
  text += ' ' + (replacing ? t('Ela substitui “{name}” e já abre.', { name: replacing }) : t('Ela entra junto com as listas que já estão aqui e já abre.'));
  // no Editar, só a primeira lista do arquivo entra no lugar da editada (backup.js, retarget)
  if (replacing && s.lists > 1) text += ' ' + t('O arquivo tem {n} listas: só a primeira ({first}) entra; para as outras, use “Adicionar lista”.', { n: s.lists, first: s.names[0] || t('lista 1') });
  return text;
}

// Confirma e aplica: apply faz a chamada que junta a lista nesta TV/computador.
async function confirmLoad(s, apply, replacing) {
  if (!await confirmDialog(t('Carregar lista?'), loadText(s, replacing), t('Carregar lista'))) return false;
  try {
    await apply();
    toast(t('Lista carregada'), 'ok');
    setTimeout(() => location.reload(), 800);
    return true;
  } catch (e) {
    toast(tr(e.message), 'error');
    return false;
  }
}

// Lista baixada enviada pelo celular: só aplica depois do OK na TV.
async function confirmRestore(s, token, closeForm) {
  closeForm();
  const ok = await confirmLoad(s, () => api('/api/pair/restore', { method: 'POST', body: JSON.stringify({ token }) }));
  if (!ok) api('/api/pair/end', { method: 'POST', body: JSON.stringify({ token }) }).catch(() => {});
}

// TV: QR Code para baixar uma lista no celular (com favoritos e histórico dela).
export function openListSave(list) {
  const status = h('p.muted', t('Preparando o QR Code...'));
  const qrBox = h('div.pair-box.hidden');
  let token = null;
  let timer = null;
  let stopped = false;
  const m = modal(t('Baixar “{name}” no celular', { name: list.name }), h('div', qrBox, status), {
    onClose() {
      stopped = true;
      clearTimeout(timer);
      if (token) api('/api/pair/end', { method: 'POST', body: JSON.stringify({ token }) }).catch(() => {});
    },
  });
  const poll = async () => {
    if (stopped) return;
    const r = await api(`/api/pair/status?token=${token}`).catch(() => null);
    if (stopped) return;
    if (r && r.downloaded) {
      status.replaceChildren(h('b', t('Lista baixada no celular.')), h('br'),
        t('Para usar em outro aparelho, abra “Adicionar lista” nele, escaneie o QR Code e escolha “Lista IPTVKZ” no celular.'));
    }
    timer = setTimeout(poll, 2000);
  };
  (async () => {
    const native = window.IPTVKZAndroid;
    const address = native && native.lanAddress ? native.lanAddress() : undefined;
    const r = await api('/api/pair/start', { method: 'POST', body: JSON.stringify({ address, list: list.id, accent: theme().accent }) }).catch(() => null);
    if (stopped) return;
    if (!r || !r.available) {
      if (nativeTvApp()) {
        status.textContent = t('Não foi possível mostrar o QR Code. Confira se a TV está conectada à rede de casa e tente de novo.');
        return;
      }
      m.close();
      downloadList(list);
      return;
    }
    token = r.token;
    await loadQrLib();
    if (stopped) return;
    const qr = window.qrcode(0, 'M');
    qr.addData(`${r.url}?lista=${encodeURIComponent(list.id)}`);
    qr.make();
    qrBox.replaceChildren(
      h('img.pair-qr', { src: qr.createDataURL(6, 3), alt: t('QR Code para baixar a lista no celular') }),
      h('div', h('b', t('Pelo celular')), h('p.muted', t('Escaneie com a câmera, no mesmo Wi-Fi da TV, e toque em “Baixar lista”. O arquivo leva a lista, os favoritos e o histórico dela, com a senha da lista: guarde com cuidado.'))));
    qrBox.classList.remove('hidden');
    status.textContent = t('Aguardando o download no celular...');
    poll();
  })().catch(() => { status.textContent = t('Não foi possível preparar o QR Code. Tente de novo.'); });
}

// Editar pelo celular: QR Code que abre no celular a lista com as abas Dados e Servidores, Atualizar, Excluir e
// Salvar. A TV aplica cada pedido que chega; a janela fica aberta (e a chave valendo) para mais mudanças.
// O bloco do QR (status e aplicação dos pedidos) serve à janela própria e à aba “Pelo celular” do Editar.
export function openListPhone(list, opts = {}) {
  let m = null;
  const box = phoneEditBox(list, { ...opts, onClosed: () => m && m.close() });
  m = modal(t('Editar “{name}” pelo celular', { name: list.name }), box.el, { onClose: box.stop });
  box.start();
}

function phoneEditBox(list, { onSaved, onRefresh, onDelete, onClosed } = {}) {
  const status = h('p.muted', t('Preparando o QR Code...'));
  const qrBox = h('div.pair-box.hidden');
  let token = null;
  let timer = null;
  let stopped = false;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    if (token) api('/api/pair/end', { method: 'POST', body: JSON.stringify({ token }) }).catch(() => {});
    token = null;
  };
  const hhmm = () => new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  async function apply(e) {
    const i = S.lists.findIndex((l) => l.id === e.id);
    if (i < 0) return;
    const old = S.lists[i];
    if (e.action === 'delete') {
      stop();
      if (onClosed) onClosed();
      toast(t('“{name}” foi excluída pelo celular', { name: old.name }), 'ok');
      if (onDelete) onDelete(old.id);
      return;
    }
    if (e.action === 'refresh') {
      status.textContent = t('Atualizando a lista...');
      if (onRefresh) await onRefresh(old.id);
      status.textContent = t('Lista atualizada às {0}. Pode continuar editando pelo celular.', { 0: hhmm() });
      return;
    }
    const f = e.fields || {};
    const next = { ...old, name: f.name || old.name, epgUrl: f.epgUrl || '' };
    if (old.type === 'xtream') {
      const all = parseServers([f.server, ...(f.servers || [])].join('\n'));
      Object.assign(next, { server: all[0] || old.server, servers: all.slice(1), username: f.username || old.username, password: f.password || old.password });
    } else if (old.source !== 'file' && /^https?:\/\//i.test(f.url || '')) next.url = f.url;
    // mudou a conexão (servidor, usuário, senha, link): recarrega a lista; só nome ou guia: só redesenha
    const conn = ['server', 'username', 'password', 'url'].some((k) => next[k] !== old[k]);
    S.lists[i] = next;
    await saveNow('lists');
    toast(t('Lista salva pelo celular'), 'ok');
    status.textContent = t('Salvo às {0}. Pode continuar editando pelo celular.', { 0: hhmm() });
    if (conn && onSaved) onSaved(next);
    else window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
  const poll = async () => {
    if (stopped) return;
    const r = await api(`/api/pair/status?token=${token}`).catch(() => null);
    if (stopped) return;
    if (r && r.edit) {
      await apply(r.edit).catch(() => toast(t('Não foi possível aplicar a mudança do celular'), 'error'));
      if (stopped || r.edit.action === 'delete') return;
    }
    timer = setTimeout(poll, 2000);
  };
  let started = false;
  const start = () => (async () => {
    if (started) return;
    started = true;
    const native = window.IPTVKZAndroid;
    const address = native && native.lanAddress ? native.lanAddress() : undefined;
    const r = await api('/api/pair/start', { method: 'POST', body: JSON.stringify({ address, list: list.id, mode: 'edit', accent: theme().accent }) }).catch(() => null);
    if (stopped) return;
    if (!r || !r.available) {
      status.textContent = t('Não foi possível mostrar o QR Code. Confira se {0} está conectado à rede de casa e tente de novo.', { 0: TV.on ? t('a TV') : t('este computador') });
      return;
    }
    token = r.token;
    await loadQrLib();
    if (stopped) return;
    const qr = window.qrcode(0, 'M');
    qr.addData(r.url);
    qr.make();
    qrBox.replaceChildren(
      h('img.pair-qr', { src: qr.createDataURL(6, 3), alt: t('QR Code para editar a lista pelo celular') }),
      h('div', h('b', t('Pelo celular')), h('p.muted', t('Escaneie com a câmera, no mesmo Wi-Fi {0}. No celular dá para mudar os dados e os servidores, atualizar ou excluir a lista; cada “Salvar” chega aqui na hora.', { 0: TV.on ? t('da TV') : t('deste computador') }))));
    qrBox.classList.remove('hidden');
    status.textContent = t('Aguardando o celular...');
    poll();
  })().catch(() => { status.textContent = t('Não foi possível preparar o QR Code. Tente de novo.'); });
  return { el: h('div', qrBox, status), start, stop };
}

// O QR só faz sentido fora do celular (no celular, edita direto pela tela)
export const canPhoneEdit = () => !isPhoneDevice();

// Links tipo http://host:porta/get.php?username=X&password=Y&type=m3u_plus viram Xtream.
// Texto colado com um ou vários endereços (um por linha, ou separados por espaço, vírgula...). Conserta o que dá:
// http faltando ou digitado errado (htp://, http:/, http;//), barra no fim, link get.php inteiro, maiúsculas.
// Sem http ou https, fica http (o mais comum nos painéis); o teste de servidores tenta o outro se não responder.
// O mesmo servidor escrito de outro jeito (http ou https, maiúsculas, barra no fim) é o mesmo: compara endereço,
// porta e caminho. info.repeated conta os que vieram repetidos no texto e ficaram de fora.
export const serverKey = (s) => String(s || '').replace(/^https?:\/\//i, '').toLowerCase().replace(/\/+$/, '');
export function parseServers(text, info) {
  const out = [];
  const seen = new Set();
  let repeated = 0;
  for (const raw of String(text || '').split(/[\s,;|]+/)) {
    let t = raw.replace(/^[<("'[]+/, '').replace(/[>)"'\].,;:]+$/, '');
    if (!t) continue;
    let https = false;
    const sch = t.match(/^h?t{1,2}p{1,2}(s?)(?:[:;.]+\/*|\/+)/i);
    if (sch) { https = !!sch[1]; t = t.slice(sch[0].length); }
    t = t.replace(/^\/+/, '');
    const m = t.match(/^([^/?#]+)([^?#]*)/);
    if (!m) continue;
    const hostPort = m[1].toLowerCase().replace(/\.+$/, '');
    const path = m[2].replace(/\/(get|player_api|xmltv)\.php.*$/i, '').replace(/\/+$/, '');
    const [host, port, more] = hostPort.split(':');
    if (more !== undefined || !/^(localhost|\d{1,3}(\.\d{1,3}){3}|[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,})$/.test(host)) continue;
    if (port !== undefined && !/^\d{1,5}$/.test(port)) continue;
    const s = `${https ? 'https' : 'http'}://${hostPort}${path}`;
    if (seen.has(serverKey(s))) { repeated++; continue; }
    seen.add(serverKey(s));
    out.push(s);
  }
  if (info) info.repeated = repeated;
  return out;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Resultado do teste de um servidor que não respondeu, em palavras: separa o servidor que caiu (fora do ar) do que a
// rede deste aparelho bloqueia (em outra rede pode funcionar), do endereço que não existe mais e da conta recusada.
// O mesmo texto está na página de editar pelo celular (src/server/pairing.js).
export const SERVER_FAIL = {
  offline: t('fora do ar'),
  blocked: t('bloqueado pela rede'),
  gone: t('endereço não existe'),
  notfound: t('endereço não encontrado'),
  expired: t('conta vencida'),
  banned: t('conta bloqueada'),
  disabled: t('conta desativada'),
  refused: t('recusou o acesso'),
};

// Servidores de uma lista Xtream (mesmo usuário e senha): o em uso primeiro, depois os outros, do mais rápido ao
// mais lento depois do teste. "Usar este" troca o servidor em uso e recarrega a lista; dá para tirar e adicionar.
// O campo de digitar só abre com "Adicionar servidor" (na TV, focar um campo abre o teclado).
// add: abre já com o campo de endereço aberto (vindo de "Adicionar outro servidor", nas telas de erro)
export function openServers(list, onChanged, onClose, { add = false } = {}) {
  let main = parseServers(list.server)[0] || list.server;
  let others = parseServers((list.servers || []).join('\n')).filter((s) => serverKey(s) !== serverKey(main));
  const results = new Map(); // servidor -> { ms, state }
  let testing = false;
  const short = (s) => String(s).replace(/^https?:\/\//, '');
  const err = h('div.error-box.hidden');
  const showErr = (msg, warn = false) => { err.textContent = msg; err.classList.toggle('hidden', !msg); err.classList.toggle('warn-box', !!warn); };
  const rowsBox = h('div.speed-box');
  const addInput = h('input.input', { placeholder: t('http://servidor.com:8080 (pode colar vários)'), autocomplete: 'off' });
  const addBox = h('div.row.hidden.add-server', { style: { gap: '8px', marginBottom: '10px' } }, addInput,
    h('button.btn.small', { type: 'button', onclick: () => addFromInput() }, t('Adicionar')));
  const addBtn = h('button.btn.small.ghost', { type: 'button', onclick: () => { addBox.classList.remove('hidden'); addInput.focus(); } }, ico('plus'), t('Adicionar servidor'));

  async function save(newMain) {
    const changed = newMain && newMain !== main;
    if (changed) { others = [main, ...others.filter((x) => x !== newMain)]; main = newMain; }
    const i = S.lists.findIndex((l) => l.id === list.id);
    if (i < 0) return;
    S.lists[i] = { ...S.lists[i], server: main, servers: others.slice() };
    list = S.lists[i];
    await saveNow('lists');
    render();
    if (changed) { toast(t('Usando {0}', { 0: short(main) }), 'ok'); onChanged && onChanged(list); }
  }
  function addFromInput() {
    const info = {};
    const parsed = parseServers(addInput.value, info);
    const have = new Set([main, ...others].map(serverKey));
    const got = parsed.filter((s) => !have.has(serverKey(s)));
    const repeated = parsed.length - got.length + info.repeated;
    if (!got.length) {
      if (!parsed.length) return showErr(addInput.value.trim() ? t('Endereço não reconhecido. Ex.: http://servidor.com:8080') : '');
      return showErr(parsed.length === 1 ? t('{0} já está nesta lista de servidores.', { 0: short(parsed[0]) }) : t('Esses servidores já estão nesta lista.'));
    }
    showErr('');
    if (repeated) toast(t('{0} de fora', { 0: plural(repeated, t('endereço repetido ficou'), t('endereços repetidos ficaram')) }), 'info');
    others.push(...got);
    addInput.value = '';
    addBox.classList.add('hidden');
    save().then(() => focusEl(addBtn));
  }
  addInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addFromInput(); } });

  function render() {
    // depois do teste: do mais rápido ao mais lento, fora do ar no fim
    const rank = (s) => { const r = results.get(s); return !r ? 1e9 : r.ms == null ? 2e9 : r.ms; };
    const sorted = results.size ? [...others].sort((a, b) => rank(a) - rank(b)) : others;
    const best = results.size ? [main, ...others].filter((s) => results.get(s) && results.get(s).ms != null).sort((a, b) => rank(a) - rank(b))[0] : null;
    rowsBox.replaceChildren(...[main, ...sorted].map((s, i) => {
      const r = results.get(s);
      return h('div.speed-row' + (i === 0 ? '.best' : ''),
        h('span.speed-host', short(s)),
        i === 0 ? h('span.badge.onair', t('EM USO')) : null,
        s === best ? h('span.badge.gold', t('mais rápido')) : null,
        // bloqueado pela rede e endereço não encontrado em amarelo: o servidor pode estar funcionando (em outra rede)
        r ? h('span.' + (r.ms == null ? (r.state === 'blocked' || r.state === 'notfound' ? 'warn' : 'bad') : r.ms < 800 ? 'good' : r.ms < 2000 ? 'warn' : 'bad'), r.ms == null ? SERVER_FAIL[r.state] || t('não respondeu') : `${r.ms} ms`)
          : testing ? h('span.faint', 'testando...') : null,
        i > 0 && !(r && r.ms == null) ? h('button.btn.small', { type: 'button', onclick: () => save(s) }, t('Usar este')) : null,
        i > 0 ? h('button.icon-btn', {
          type: 'button',
          title: t('Tirar este servidor'),
          onclick: () => { others = others.filter((x) => x !== s); results.delete(s); save(); },
        }, ico('trash')) : null);
    }));
  }

  const testBtn = h('button.btn.small.primary', {
    type: 'button',
    onclick: async () => {
      showErr('');
      testBtn.disabled = true;
      testBtn.replaceChildren(h('div.spinner.small'), 'Testando...');
      testing = true;
      results.clear();
      render();
      try {
        const r = await api('/api/list-speed', { method: 'POST', body: JSON.stringify({ id: list.id, server: main, servers: others, username: list.username }) });
        results.clear();
        for (const x of r.results) results.set(x.server, x);
        // endereço que só respondeu no outro protocolo (http <-> https): guarda o que funcionou
        const fixed = r.results.map((x) => x.server);
        if (fixed.length && (fixed[0] !== main || fixed.slice(1).join() !== others.join())) {
          main = fixed[0];
          others = fixed.slice(1);
          await save();
        } else render();
        const best = r.fastest >= 0 ? r.results[r.fastest] : null;
        if (best && r.fastest > 0) toast(t('{0} está mais rápido que o em uso', { 0: short(best.server) }), 'info');
        // bloqueado pela rede não é servidor caído: em outra rede (os dados do celular, por exemplo) pode funcionar
        const blockedN = r.results.filter((x) => x.state === 'blocked').length;
        if (blockedN) {
          // aviso, não erro: o servidor pode estar funcionando
          showErr(t('{0} pela rede deste aparelho (operadora ou roteador), não fora do ar. Em outra rede, como os dados do celular, {1}.', { 0: blockedN === 1 ? t('Um servidor está bloqueado') : t('{n} servidores estão bloqueados', { n: blockedN }), 1: blockedN === 1 ? t('ele pode funcionar') : t('eles podem funcionar') }), true);
        }
      } catch (e2) {
        showErr(tr(e2.message || String(e2)));
      } finally {
        testing = false;
        render();
        testBtn.disabled = false;
        testBtn.replaceChildren(ico('refresh'), t('Testar de novo'));
        // o botão desativado durante o teste perde o foco: no controle, ele voltava para a tela atrás da janela
        if (win && !win.el.contains(document.activeElement)) focusEl(testBtn);
      }
    },
  }, ico('refresh'), t('Testar servidores'));

  render();
  const win = modal(t('Servidores · {name}', { name: list.name }), h('div',
    h('p.muted', { style: { margin: '0 0 12px' } }, t('Endereços da mesma conta (mesmo usuário e senha). O primeiro é o que está em uso; se ele cair, o app usa o próximo.')),
    err, rowsBox, addBox,
    h('div.row.servers-acts', { style: { gap: '8px', marginTop: '4px' } }, testBtn, addBtn)), { wide: true, onClose });
  // já abre testando: quem está funcionando aparece sem precisar clicar. Vindo de "Adicionar outro servidor" (telas de
  // erro), o campo de endereço já abre e fica com o foco (na TV, o OK abre o teclado; no celular, o toque).
  setTimeout(() => {
    if (S.lists.some((l) => l.id === list.id)) testBtn.click();
    if (add) {
      addBox.classList.remove('hidden');
      focusEl(addInput);
    } else focusEl(testBtn);
  }, 50);
}

// Link digitado ou colado: sem http (o mais comum nos provedores) ganha http://; espaços e aspas em volta saem.
// Esquema digitado errado (htp://, http:/, http;//) é consertado como no campo do servidor Xtream.
export function fixLink(text) {
  let t = String(text || '').trim().replace(/^[<("']+/, '').replace(/[>)"']+$/, '');
  const sch = t.match(/^h?t{1,2}p{1,2}(s?)(?:[:;.]+\/*|\/+)/i);
  if (sch) t = `http${sch[1] ? 's' : ''}://` + t.slice(sch[0].length);
  else if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#]|$)|^localhost(:\d+)?([/?#]|$)/i.test(t)) t = 'http://' + t;
  return t;
}

// Nome de uma lista sem nome: o servidor dela (sem "www.").
function linkName(url) {
  try { return new URL(url).hostname.replace(/^www\./, '') || t('Minha lista'); } catch { return t('Minha lista'); }
}

// Nome automático que já existe em outra lista ganha um número ("servidor.com 2"), para dar para saber qual é qual.
function freeName(base, id) {
  const taken = new Set(S.lists.filter((l) => l.id !== id).map((l) => l.name));
  let n = base;
  for (let i = 2; taken.has(n); i++) n = `${base} ${i}`;
  return n;
}

function xtreamFromUrl(url) {
  try {
    const u = new URL(url.trim());
    const user = u.searchParams.get('username');
    const pass = u.searchParams.get('password');
    if (user && pass && /get\.php|player_api\.php/i.test(u.pathname)) {
      return { server: `${u.protocol}//${u.host}`, username: user, password: pass };
    }
  } catch {}
  return null;
}

// Vários endereços colados no Servidor: mostra o que foi reconhecido e deixa escolher o principal (o primeiro vem
// marcado); os outros ficam de reserva, e o app troca para eles se o principal cair. Devolve a ordem final
// (principal primeiro) ou null se cancelar. Mouse, toque e controle: cada endereço é um botão.
function confirmServers(found, repeated = 0) {
  return new Promise((resolve) => {
    let chosen = found[0];
    let done = false;
    const short = (s) => s.replace(/^https?:\/\//, '');
    const box = h('div.server-picks');
    const paint = () => box.replaceChildren(...found.map((s) => h('button.server-pick' + (s === chosen ? '.on' : ''), {
      type: 'button',
      onclick: () => { chosen = s; paint(); },
    }, h('span.server-dot'), h('span.server-host', short(s)), s === chosen ? h('span.badge', t('Principal')) : h('span.faint', t('Reserva')))));
    paint();
    const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
    const m = modal(t('Servidores encontrados'), [
      h('p.muted', t('Reconhecemos {found} endereços da mesma conta. Escolha o principal; os outros ficam de reserva, e o app troca para eles se o principal cair.', { found: found.length })),
      repeated ? h('p.muted', t('{0} de fora (o mesmo servidor escrito de outro jeito).', { 0: plural(repeated, t('endereço repetido ficou'), t('endereços repetidos ficaram')) })) : null,
      box,
      h('div.form-actions',
        h('button.btn.ghost', { type: 'button', onclick: () => finish(null) }, t('Cancelar')),
        h('button.btn.primary', { type: 'button', onclick: () => finish([chosen, ...found.filter((s) => s !== chosen)]) }, t('Usar estes servidores'))),
    ], { onClose: () => finish(null) });
    if (TV.on) setTimeout(() => focusEl(m.el.querySelector('.server-pick.on')), 60);
  });
}

// Identidade da lista: mesma conta no mesmo servidor é a mesma lista, seja qual for o nome
// e mesmo que uma tenha sido cadastrada como Xtream e a outra pelo link get.php.
function listKey(l) {
  if (l.type !== 'xtream' && l.source === 'file') return null;
  const cfg = l.type === 'xtream' ? (xtreamFromUrl(l.server || '') || l) : xtreamFromUrl(l.url || '');
  const raw = cfg ? cfg.server : l.url;
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : 'http://' + raw);
  } catch {
    return String(raw).trim().toLowerCase();
  }
  if (cfg) return `xtream|${u.host.toLowerCase()}|${cfg.username}`;
  return `url|${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}${u.search}`;
}

function findDuplicate(list) {
  const key = listKey(list);
  return key ? S.lists.find((l) => l.id !== list.id && listKey(l) === key) : null;
}

export function openListForm(existing, onSaved, onDelete, { onRefresh } = {}) {
  const ex = existing || {};
  let tab = ex.type === 'xtream' ? 'xtream' : ex.source === 'file' ? 'file' : existing ? 'url' : 'xtream';
  let pickedFile = null;
  let pairFile = null; // arquivo .m3u que chegou pelo celular (QR Code): já está no aparelho, esperando o Salvar
  const listId = ex.id || uid(); // o mesmo id em novas tentativas, para não criar listas repetidas

  const err = h('div.error-box.hidden');
  const name = h('input.input', { value: ex.name || '', placeholder: t('Ex.: Minha lista') });
  const url = h('input.input', { value: ex.url || '', placeholder: t('http://.../lista.m3u') });
  const server = h('input.input', { value: ex.server || '', placeholder: t('http://servidor.com:8080') });
  // Reservas da mesma conta: a tela fica em Configurações > Servidores. Aqui só guarda o que veio junto
  // (vários endereços colados no Servidor, ou o campo do celular), e mantém os que a lista já tinha.
  const reserves = parseServers((ex.servers || []).join('\n'));
  const mainServer = () => parseServers(server.value)[0] || server.value.trim();
  const serverLines = () => reserves.filter((s) => serverKey(s) !== serverKey(mainServer()));
  const user = h('input.input', { value: ex.username || '', autocomplete: 'off' });
  const pass = h('input.input', { value: ex.password || '', type: 'password', autocomplete: 'new-password' });
  const showPass = h('button.icon-btn', { type: 'button', title: t('Mostrar senha'), onclick: () => { pass.type = pass.type === 'password' ? 'text' : 'password'; } }, ico('eye'));
  const epgUrl = h('input.input', { value: ex.epgUrl || '', placeholder: t('Opcional: http://.../guia.xml(.gz)') });
  const tz = h('select.input');
  for (let i = -12; i <= 12; i++) tz.append(h('option', { value: i, selected: Number(ex.tzOffset || 0) === i }, i === 0 ? t('Sem ajuste') : `${i > 0 ? '+' : ''}${i} h`));
  // .php: o get.php baixado do painel Xtream também é uma lista (o que vale é o conteúdo, conferido ao escolher)
  const fileInput = h('input', { type: 'file', accept: '.m3u,.m3u8,.txt,.php', style: { display: 'none' } });
  // só aparece quando o QR Code do celular estiver na tela
  const phoneHint = h('div.hint.hidden', t('Pelo celular: escaneie o QR Code acima e escolha “Lista IPTVKZ”.'));
  // Carregar lista: arquivo baixado pelo botão “Baixar lista” (aqui ou em outro aparelho)
  let loadFile = null;
  const loadInput = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
  const loadLabel = h('span.muted', t('Nenhum arquivo escolhido'));
  // Confere o arquivo assim que é escolhido (um app, um vídeo ou uma página não viram lista): o erro aparece na hora,
  // antes de enviar. O servidor confere de novo ao receber.
  const pickError = (label, msg) => { label.textContent = msg; label.classList.add('err-text'); };
  const pickOk = (label, text) => { label.textContent = text; label.classList.remove('err-text'); };
  loadInput.addEventListener('change', () => {
    loadFile = loadInput.files[0] || null;
    if (!loadFile) return;
    pickOk(loadLabel, loadFile.name);
    const f = loadFile;
    headOf(f).then((head) => {
      if (loadFile !== f) return;
      if (!/^\s*\{/.test(head.replace(/^(\uFEFF|\u00EF\u00BB\u00BF)/, ''))) { loadFile = null; pickError(loadLabel, t('Esse arquivo não é uma lista baixada do IPTVKZ. O certo começa com “iptvkz-lista” e termina em .json.')); }
    });
  });
  const fileLabel = h('span.muted', ex.source === 'file' ? t('Arquivo já enviado. Escolha outro só se quiser trocar.') : nativeTvApp() ? '' : t('Nenhum arquivo escolhido'));
  fileInput.addEventListener('change', () => {
    pickedFile = fileInput.files[0] || null;
    if (!pickedFile) return;
    const f = pickedFile;
    pickOk(fileLabel, `${f.name} (${(f.size / 1048576).toFixed(1)} MB)`);
    headOf(f).then((head) => {
      if (pickedFile !== f) return;
      const problem = m3uFileProblem(head);
      if (problem) { pickedFile = null; return pickError(fileLabel, problem); }
      if (!name.value) name.value = f.name.replace(/\.(m3u8?|txt|php)$/i, '');
    });
  });

  const xtHint = h('div.hidden', { style: { marginTop: '-6px', marginBottom: '14px' } });
  url.addEventListener('input', () => {
    const x = xtreamFromUrl(url.value);
    xtHint.classList.toggle('hidden', !x);
    if (x) {
      xtHint.replaceChildren(h('span.muted', t('Esse link é de um servidor Xtream. Usar como Xtream traz filmes, séries e guia completos. ')),
        h('button.btn.small', {
          type: 'button',
          onclick: () => {
            server.value = x.server;
            user.value = x.username;
            pass.value = x.password;
            setTab('xtream');
          },
        }, t('Usar como Xtream')));
    }
  });
  // Vários links de uma vez (colados ou digitados): confirma os servidores numa janela e segue para o login.
  // Um link get.php no meio já traz usuário e senha.
  let asking = false;
  async function askServers(text) {
    const info = {};
    const many = parseServers(text, info);
    if (asking) return false;
    // o mesmo endereço colado mais de uma vez: um só, sem janela
    if (many.length === 1 && info.repeated) {
      server.value = many[0];
      toast(t('{0} de fora', { 0: plural(info.repeated, t('endereço repetido ficou'), t('endereços repetidos ficaram')) }), 'info');
      paintReserves();
      return true;
    }
    if (many.length < 2) return false;
    asking = true;
    const creds = String(text).split(/[\s,;|]+/).map((t) => xtreamFromUrl(t.replace(/^[<("'[]+|[>)"'\].,;:]+$/g, ''))).find(Boolean);
    const order = await confirmServers(many, info.repeated);
    asking = false;
    if (!order) { if (parseServers(server.value).length > 1) server.value = ''; return true; }
    server.value = order[0];
    reserves.splice(0, reserves.length, ...order.slice(1));
    if (creds && !user.value) { user.value = creds.username; pass.value = creds.password; }
    paintReserves();
    setTimeout(() => focusEl(!user.value ? user : !pass.value ? pass : name), 60);
    return true;
  }
  server.addEventListener('paste', (e) => {
    const text = (e.clipboardData || window.clipboardData)?.getData('text') || '';
    const info = {};
    const many = parseServers(text, info);
    if (many.length < 2 && !(many.length === 1 && info.repeated)) return;
    e.preventDefault();
    askServers(text);
  });
  server.addEventListener('change', async () => {
    if (await askServers(server.value)) return;
    const many = parseServers(server.value);
    const x = xtreamFromUrl(server.value);
    if (x) {
      server.value = x.server;
      user.value = x.username;
      pass.value = x.password;
    } else if (many.length) setServers(many[0], many.slice(1));
    paintReserves();
  });

  const field = (label, input, hint) => h('div.field', h('label', label), input, hint ? h('div.hint', hint) : null);

  // Abaixo do Servidor: quantos de reserva vieram junto (some quando não há nenhum)
  const serverHint = h('div.hint');
  const SERVER_TIP = t('Endereço com porta, como o provedor informou. Pode colar o link get.php inteiro, ou vários endereços de uma vez.');
  function paintReserves() {
    const extra = serverLines();
    serverHint.textContent = extra.length
      ? t('Mais {extra} {1} de reserva: {2}.', { extra: extra.length, 1: extra.length === 1 ? t('servidor') : t('servidores'), 2: extra.map((s) => s.replace(/^https?:\/\//, '')).join(', ') })
      : SERVER_TIP;
  }
  paintReserves();
  const setServers = (main, extra) => {
    if (main) server.value = main;
    for (const x of extra || []) if (serverKey(x) !== serverKey(mainServer()) && !reserves.some((r) => serverKey(r) === serverKey(x))) reserves.push(x);
    paintReserves();
  };
  // Editar uma lista Xtream: mostra o servidor em uso e um botão que abre a janela de Servidores, que já testa
  // todos ao abrir (dá para ver quem funciona, trocar o em uso e adicionar mais).
  const editServers = existing && ex.type === 'xtream';
  const serversBtn = editServers ? h('button.btn', { type: 'button' }) : null;
  const paintServersBtn = () => {
    const n = 1 + serverLines().length;
    serversBtn.replaceChildren(ico('server'), n > 1 ? t('Ver e adicionar servidores ({n})', { n }) : t('Adicionar servidores'));
  };
  if (editServers) {
    server.readOnly = true;
    paintServersBtn();
    serversBtn.addEventListener('click', () => {
      const live = S.lists.find((l) => l.id === ex.id) || ex;
      openServers({ ...live, server: mainServer(), servers: serverLines() }, null, () => {
        const now = S.lists.find((l) => l.id === ex.id);
        if (now) {
          server.value = now.server;
          reserves.splice(0, reserves.length, ...parseServers((now.servers || []).join('\n')));
        }
        paintServersBtn();
        setTimeout(() => focusEl(serversBtn), 50);
      });
    });
  }
  const panes = {
    xtream: h('div',
      editServers ? h('div.field', h('label', t('Servidor em uso')), h('div.row.server-row', server, serversBtn),
        h('div.hint', t('Para ver quais servidores estão funcionando, trocar o em uso ou incluir mais, abra os servidores.')))
        : h('div.field', h('label', t('Servidor')), server, serverHint),
      h('div.row.cred-row', field(t('Usuário'), user), h('div.field', h('label', t('Senha')), h('div.row', { style: { gap: '4px' } }, pass, showPass)))),
    url: h('div', field(t('Link da lista (M3U/M3U8)'), url), xtHint),
    file: h('div', h('div.field', h('label', t('Arquivo da lista')),
      // os apps da TV (e o Android) não abrem seletor de arquivos: lá o arquivo vem pelo celular, no QR Code
      nativeTvApp() ? fileLabel : h('div.row.file-row', h('button.btn', { type: 'button', onclick: () => fileInput.click() }, ico('upload'), t('Escolher arquivo')), fileLabel), fileInput,
      nativeTvApp() ? h('div.hint', isPhoneDevice() ? OLD_APP : t('Este aparelho não abre arquivos: escaneie o QR Code acima com o celular e escolha “Arquivo M3U” por lá.')) : null)),
    load: h('div', h('div.field', h('label', t('Arquivo da lista baixada')),
      // os apps da TV não abrem seletor de arquivos: lá o arquivo vem pelo celular
      nativeTvApp() ? null : h('div.row.file-row', h('button.btn', { type: 'button', onclick: () => loadInput.click() }, ico('upload'), t('Escolher arquivo')), loadLabel), loadInput,
      phoneHint,
      existing && nativeTvApp() ? h('div.hint', t('Nesta TV o arquivo chega pelo celular: em “Adicionar lista”, escaneie o QR Code e escolha “Lista IPTVKZ”.')) : null,
      h('div.hint', existing
        ? t('O arquivo começa com “iptvkz-lista” e é gerado pelo botão “Baixar lista”. Ele substitui “{name}” (dados, favoritos e histórico); as outras listas continuam.', { name: ex.name })
        : t('O arquivo começa com “iptvkz-lista” e é gerado pelo botão “Baixar lista”. A lista entra com favoritos e histórico; as outras continuam.')))),
  };
  const tabBtns = {
    xtream: h('button', { type: 'button', onclick: () => setTab('xtream') }, ico('server'), t('Xtream Codes')),
    url: h('button', { type: 'button', onclick: () => setTab('url') }, ico('link'), t('Link M3U')),
    file: h('button', { type: 'button', onclick: () => setTab('file') }, ico('file'), t('Arquivo M3U')),
  };
  tabBtns.load = h('button', { type: 'button', onclick: () => setTab('load') }, ico('upload'), t('Lista IPTVKZ'));
  // Editar: a mesma edição pelo celular do menu da lista, numa aba (fora do celular, onde já se edita na tela)
  let phoneBox = null;
  if (existing && canPhoneEdit()) {
    phoneBox = phoneEditBox(ex, { onSaved, onRefresh, onDelete, onClosed: () => m.close() });
    panes.phone = phoneBox.el;
    tabBtns.phone = h('button', { type: 'button', onclick: () => setTab('phone') }, ico('qr'), t('Pelo celular'));
  }
  const extras = h('div');
  const paneBox = h('div');
  function setTab(tb) {
    tab = tb;
    for (const [k, b] of Object.entries(tabBtns)) b.classList.toggle('on', k === tb);
    paneBox.replaceChildren(panes[tb]);
    extras.classList.toggle('hidden', tb === 'load' || tb === 'phone');
    saveBtn.textContent = tb === 'load' ? t('Carregar lista') : existing ? t('Salvar e recarregar') : t('Adicionar lista');
    // pelo celular, cada “Salvar” do celular já vale: o botão daqui não tem o que salvar
    saveBtn.classList.toggle('hidden', tb === 'phone');
    if (tb === 'phone' && phoneBox) phoneBox.start();
  }
  const saveBtn = h('button.btn.primary', { type: 'submit' }, existing ? t('Salvar e recarregar') : t('Adicionar lista'));
  setTab(tab);
  // TV e PC: QR para mandar a lista pelo celular (no PC é opcional, dá para digitar). No celular não faz sentido.
  const touchOnly = isPhoneDevice();
  const pairing = !touchOnly && !existing ? pairingBox((list) => {
    // o que veio do celular entra no mesmo caminho do formulário (validação e lista repetida)
    const x = list.type === 'm3u' ? xtreamFromUrl(list.url) : xtreamFromUrl(list.server);
    name.value = list.name;
    const fromPhone = list.type === 'xtream' ? parseServers(`${list.server}\n${list.servers || ''}`) : [];
    if (list.source === 'file' && list.pairFile) {
      // arquivo .m3u mandado pelo celular: já está aqui, só falta salvar a lista
      pairFile = list.pairFile;
      fileLabel.textContent = t('Arquivo recebido do celular{0}', { 0: list.size ? ` (${(list.size / 1048576).toFixed(1)} MB)` : '' });
      setTab('file');
    } else if (x) { server.value = x.server; user.value = x.username; pass.value = x.password; setTab('xtream'); setServers(null, fromPhone); }
    else if (list.type === 'xtream') { setServers(fromPhone[0] || list.server, fromPhone.slice(1)); user.value = list.username; pass.value = list.password; setTab('xtream'); }
    else { url.value = list.url; setTab('url'); }
    form.dispatchEvent(new Event('submit', { cancelable: true }));
  }, (summary, token) => confirmRestore(summary, token, () => m.close()), () => phoneHint.classList.remove('hidden')) : null;

  const form = h('form',
    pairing && pairing.el,
    err,
    h('div.tabs', Object.values(tabBtns)),
    paneBox,
    extras,
    // vale em todas as plataformas: no navegador da TV usando o PC, o "aparelho" é o computador
    h('p.faint', { style: { fontSize: '12px', margin: '0 0 8px' } }, t('Os dados da lista ficam guardados só no aparelho onde o IPTVKZ está instalado.')),
    h('div.form-actions',
      existing && onDelete ? h('button.btn.danger', {
        type: 'button',
        style: { marginRight: 'auto' },
        onclick: async () => {
          if (!await confirmDialog(t('Excluir lista'), t('Excluir “{name}”? Favoritos e progresso dessa lista também serão apagados.', { name: ex.name }), t('Excluir'), true)) return;
          m.close();
          onDelete(ex.id);
        },
      }, ico('trash'), t('Excluir lista')) : null,
      h('button.btn.ghost', { type: 'button', onclick: () => m.close() }, t('Cancelar')), saveBtn));

  extras.append(field(t('Nome'), name),
    h('details', { style: { margin: '4px 0 12px' } },
      h('summary.muted', { style: { cursor: 'pointer', marginBottom: '12px' } }, t('Guia de programação (EPG)')),
      field(t('URL do guia (XMLTV)'), epgUrl, t('Deixe vazio para usar o guia que vem com a lista, se houver.')),
      field(t('Corrigir horário do guia'), tz, t('Use se a programação aparecer adiantada ou atrasada.'))));

  const showErr = (msg) => {
    err.textContent = msg;
    err.classList.toggle('hidden', !msg);
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showErr('');
    if (tab === 'load') {
      if (!loadFile) return showErr(nativeTvApp() ? (isPhoneDevice() ? OLD_APP : t('Use o QR Code acima com o celular e escolha “Lista IPTVKZ”.')) : t('Escolha o arquivo da lista baixada.'));
      try {
        const body = await loadFile.text();
        const { summary } = await api('/api/list-import?dry=1', { method: 'POST', body });
        m.close();
        // no Editar, o arquivo entra no lugar desta lista
        const target = existing ? `?target=${encodeURIComponent(ex.id)}` : '';
        await confirmLoad(summary, () => api(`/api/list-import${target}`, { method: 'POST', body }), existing ? ex.name : null);
      } catch (e2) {
        showErr(tr(e2.message || String(e2)));
      }
      return;
    }
    const list = {
      id: listId,
      name: name.value.trim(),
      type: tab === 'xtream' ? 'xtream' : 'm3u',
      source: tab === 'file' ? 'file' : 'url',
      epgUrl: epgUrl.value.trim(),
      tzOffset: Number(tz.value) || 0,
      createdAt: ex.createdAt || Date.now(),
    };
    if (tab === 'xtream') {
      Object.assign(list, { server: server.value.trim(), servers: serverLines(), username: user.value.trim(), password: pass.value });
      if (!list.server || !list.username || !list.password) return showErr(t('Preencha servidor, usuário e senha.'));
      if (!list.name) list.name = freeName(list.server.replace(/^https?:\/\//, '').split(/[:/]/)[0], list.id);
    } else if (tab === 'url') {
      list.url = fixLink(url.value);
      url.value = list.url;
      if (!/^https?:\/\/[^/\s]+/i.test(list.url)) return showErr(t('Informe o link da lista, como http://servidor.com/lista.m3u'));
      // sem nome: o do servidor (com várias listas, "Minha lista" repetido não diz qual é qual)
      if (!list.name) list.name = freeName(linkName(list.url), list.id);
    } else {
      if (!pickedFile && !pairFile && ex.source !== 'file') return showErr(nativeTvApp() ? (isPhoneDevice() ? OLD_APP : t('Escaneie o QR Code acima com o celular e mande o arquivo por “Arquivo M3U”.')) : t('Escolha o arquivo .m3u da lista.'));
      if (!list.name) list.name = freeName(t('Minha lista'), list.id);
    }

    const dup = findDuplicate(list);
    if (dup) return showErr(t('Lista já adicionada: esta conta já está salva como “{name}”.', { name: dup.name }));

    saveBtn.disabled = true;
    saveBtn.replaceChildren(h('div.spinner.small'), 'Salvando...');
    try {
      if (tab === 'file' && pickedFile) {
        await api(`/api/m3u?list=${encodeURIComponent(list.id)}`, { method: 'POST', body: pickedFile });
      } else if (tab === 'file' && pairFile) {
        await api(`/api/m3u-pair?list=${encodeURIComponent(list.id)}&file=${pairFile}`, { method: 'POST' });
        pairFile = null;
      }
      const i = S.lists.findIndex((l) => l.id === list.id);
      if (i >= 0) S.lists[i] = list;
      else S.lists.push(list);
      await saveNow('lists');
      // Salvou: fecha na hora e confirma. O carregamento (e eventual erro) aparece na tela principal.
      m.close();
      toast(existing ? t('Lista atualizada') : t('Lista adicionada'), 'ok');
      onSaved(list);
      return;
    } catch (e2) {
      showErr(tr(e2.message || String(e2)));
      saveBtn.disabled = false;
      saveBtn.replaceChildren(existing ? t('Salvar e recarregar') : t('Tentar de novo'));
    }
  });

  const m = modal(existing ? t('Editar lista') : t('Adicionar lista'), form, { wide: true, onClose: () => { if (pairing) pairing.stop(); if (phoneBox) phoneBox.stop(); } });
  setTimeout(() => (tab === 'xtream' ? server : tab === 'url' ? url : name).focus(), 50);
  return m;
}

export function welcomeView(onAdd) {
  return h('div.center-state.welcome',
    h('img.logo-big', { src: '/img/icon-256.webp', alt: '' }),
    h('h2', t('Bem-vindo ao IPTVKZ')),
    h('p', t('Adicione a sua lista para começar. Funciona com links M3U, arquivos .m3u e contas Xtream Codes.')),
    h('button.btn.primary.big', { style: { marginTop: '10px' }, onclick: onAdd }, ico('plus'), t('Adicionar minha lista')));
}
