// Configurações: listas, categorias (ocultar/ordenar), reprodução e sobre.
import { t, locale, lang, langSetting, setLang, LANGS } from '../core/i18n.js';
import { h, ico, fmtAgo, confirmDialog, toast, modal } from '../core/util.js';
import { installTvButton, fromPlay } from './installtv.js';
import { reportButton } from './report.js';
import { personalizeSection } from './personalize.js';
import { isBeta, debugOn, setDebug } from '../core/debug.js';
import {
  S, C, activeList, orderedCats, setCatHidden, setCatOrder, resetCats, setSetting, saveNow, api,
  parentalEnabled, adultLocked, pinHash, checkPin, unlockAdult, lockAdult, setCatAdult, adultCatCount, buildLabel,
} from '../core/store.js';
import { pinDialog } from './pin.js';
import { TV, setTvMode, exitApp, focusEl } from '../tv/tv.js';
import { showTermsDialog } from './terms.js';
import { openListSave, downloadList, openServers, canPhoneEdit } from './lists.js';

const TYPE = { xtream: t('Xtream Codes'), url: t('Link M3U'), file: t('Arquivo M3U') };

function listType(l) {
  return l.type === 'xtream' ? 'xtream' : l.source === 'file' ? 'file' : 'url';
}

function host(l) {
  const raw = l.type === 'xtream' ? l.server : l.url;
  if (!raw) return ''; // lista de arquivo: não tem endereço
  try { return new URL(/^https?:/.test(raw) ? raw : 'http://' + raw).host; } catch { return ''; }
}

export function settingsView(params, ctx) {
  ctx.setTitle(t('Configurações'));
  const page = h('div.page.settings');

  // ---------- listas ----------
  const cards = h('div.list-cards');
  const act = activeList();
  // a lista em uso sempre primeiro (à esquerda)
  for (const l of [...S.lists].sort((x, y) => (act && y.id === act.id) - (act && x.id === act.id))) {
    const isActive = act && l.id === act.id;
    const type = listType(l);
    const stats = h('div.stats');
    if (isActive && C()) {
      const c = C();
      stats.append(
        h('span', t('{0} canais', { 0: c.live.items.length.toLocaleString(locale()) })),
        h('span', t('{0} filmes', { 0: c.movies.items.length.toLocaleString(locale()) })),
        h('span', t('{0} séries', { 0: c.series.items.length.toLocaleString(locale()) })),
      );
    }
    cards.append(h('div.list-card' + (isActive ? '.active' : ''),
      h('div.top', ico(type === 'xtream' ? 'server' : type === 'file' ? 'file' : 'link'),
        h('div', { style: { minWidth: 0, flex: 1 } }, h('div.nm-row', h('div.nm', l.name), h('span.ldot', { 'data-ldot': l.id })), h('div.ty', [TYPE[type], host(l)].filter(Boolean).join(' · ')),
          // status verificado (ativa, vence em breve, vencida...), preenchido pelo app (paintListStatus)
          h('div.lc-st', { 'data-lstat': l.id })),
        isActive ? h('span.badge.onair', t('EM USO')) : null),
      stats,
      isActive && C() ? h('div.faint', { style: { fontSize: '12px' } }, t('Atualizada {0}', { 0: fmtAgo(C().updatedAt) })) : null,
      h('div.acts',
        !isActive ? h('button.btn.small.primary', { onclick: () => ctx.useList(l.id) }, t('Usar esta')) : null,
        h('button.btn.small', { onclick: () => ctx.refreshList(l.id) }, ico('refresh'), t('Atualizar')),
        h('button.btn.small', { onclick: () => ctx.editList(l) }, ico('edit'), t('Editar')),
        // o resto num menu: o cartão fica com poucos botões (no PC, na TV e no celular)
        h('button.btn.small', { title: t('Mais opções desta lista'), onclick: () => listMenu(l) }, ico('more'), t('Mais')))));
  }
  // Mais opções de uma lista: janela com uma opção por linha (funciona igual com mouse, controle e toque)
  function listMenu(l) {
    const isXt = listType(l) === 'xtream';
    let m;
    const item = (icon, label, hint, fn, danger) => h('button.btn.menu-opt' + (danger ? '.danger' : ''), { type: 'button', onclick: () => { m.close(); fn(); } },
      ico(icon), h('span', h('b', label), hint ? h('small', hint) : null));
    m = modal(l.name, h('div.list-opts',
      isXt ? item('server', t('Servidores'), t('Testar e trocar o endereço do provedor'), () => openServers(l, (nl) => ctx.refreshList(nl.id))) : null,
      canPhoneEdit() ? item('qr', t('Editar pelo celular'), t('QR Code para mudar a lista no celular'), () => ctx.phoneEdit(l)) : null,
      item('download', t('Baixar lista'), TV.on ? t('Leva a lista para outro aparelho pelo celular') : t('Arquivo para usar em outro aparelho'), () => (TV.on ? openListSave(l) : downloadList(l))),
      item('trash', t('Excluir lista'), t('Apaga também favoritos e progresso dela'), async () => {
        if (await confirmDialog(t('Excluir lista'), t('Excluir “{name}”? Favoritos e progresso dessa lista também serão apagados.', { name: l.name }), t('Excluir'), true)) ctx.deleteList(l.id);
      }, true)));
    setTimeout(() => focusEl(m.el ? m.el.querySelector('.menu-opt') : document.querySelector('.modal .menu-opt')), 50);
  }

  // até 2 listas: bloco à direita delas; com 3 ou mais, uma linha própria embaixo
  cards.append(h('button.list-card.add-card' + (S.lists.length >= 3 ? '.add-row' : ''), { onclick: () => ctx.addList() }, ico('plus'), t('Adicionar lista')));
  // sem nenhuma lista não há o que trocar: a dica é adicionar
  const listHint = !S.lists.length ? t('Nenhuma lista ainda. Adicione a sua para começar.')
    : TV.on || !matchMedia('(max-width: 760px)').matches ? t('Troque de lista pelo seletor no topo da barra lateral.') : t('Troque de lista pelo último botão da barra de baixo, o que mostra o nome da lista.');
  page.append(h('div.set-section', h('h3', t('Listas')), h('p', listHint), cards));

  // ---------- categorias ----------
  if (C()) {
    let section = 'live';
    const editor = h('div.cat-editor');
    const tabs = h('div.tabs');
    const names = { live: t('TV ao Vivo'), movies: t('Filmes'), series: t('Séries') };
    const renderTabs = () => tabs.replaceChildren(...Object.entries(names).map(([k, n]) =>
      h('button' + (k === section ? '.on' : ''), { onclick: () => { section = k; renderTabs(); renderEditor(); } }, n)));
    let dragId = null;

    function renderEditor() {
      const cats = orderedCats(section);
      editor.replaceChildren();
      if (!cats.length) {
        editor.append(h('div.empty', t('Nenhuma categoria nesta seção.')));
        return;
      }
      for (const c of cats) {
        const row = h('div.cat-row' + (c.hidden ? '.off' : ''), { draggable: 'true' },
          h('span.grip', { title: t('Arraste para reordenar') }, ico('grip')),
          h('span.nm', c.name), h('span.n', String(c.count)),
          adultLocked() ? null : h('button.adult-tag' + (c.adult ? '.on' : ''), {
            title: c.adult ? t('Marcada como adulta (clique para desmarcar)') : t('Marcar como conteúdo adulto'),
            onclick: () => { setCatAdult(section, c.id, !c.adult); renderEditor(); ctx.refreshNav(); },
          }, '18+'),
          h('button.icon-btn', { title: t('Subir'), onclick: () => move(c.id, -1) }, ico('up')),
          h('button.icon-btn', { title: t('Descer'), onclick: () => move(c.id, 1) }, ico('down')),
          h('button.icon-btn', {
            title: c.hidden ? t('Mostrar') : t('Ocultar'),
            onclick: () => { setCatHidden(section, c.id, !c.hidden); renderEditor(); ctx.refreshNav(); },
          }, ico(c.hidden ? 'eyeOff' : 'eye')));
        row.addEventListener('dragstart', () => { dragId = c.id; row.classList.add('drag'); });
        row.addEventListener('dragend', () => { row.classList.remove('drag'); dragId = null; });
        row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('over'); });
        row.addEventListener('dragleave', () => row.classList.remove('over'));
        row.addEventListener('drop', (e) => {
          e.preventDefault();
          row.classList.remove('over');
          if (!dragId || dragId === c.id) return;
          const ids = orderedCats(section).map((x) => x.id).filter((id) => id !== dragId);
          ids.splice(ids.indexOf(c.id), 0, dragId);
          setCatOrder(section, ids);
          renderEditor();
        });
        editor.append(row);
      }
    }
    function move(id, d) {
      const ids = orderedCats(section).map((x) => x.id);
      const i = ids.indexOf(id);
      const j = i + d;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      setCatOrder(section, ids);
      renderEditor();
    }
    renderTabs();
    renderEditor();
    page.append(h('div.set-section',
      h('h3', t('Categorias')),
      h('p', t('Oculte o que você não assiste e arraste para mudar a ordem. Vale só para “{0}”.', { 0: act ? act.name : '' })),
      tabs,
      editor,
      h('div.row', { style: { marginTop: '10px' } },
        h('button.btn.small', { onclick: () => { resetCats(section); renderEditor(); ctx.refreshNav(); } }, ico('refresh'), t('Mostrar todas e restaurar ordem')))));
  }

  // ---------- TV e outros aparelhos ----------
  const sw = (checked, onchange, label) => {
    const input = h('input', { type: 'checkbox', checked, onchange: (e) => onchange(e.target.checked, e.target) });
    return h('label.switch', input, h('span.tr'), h('span', label));
  };
  const tvBody = h('div.pref-grid');
  // App instalado na TV LG ou no Android: o servidor roda dentro do próprio aparelho, então as opções do
  // computador (acesso pela rede, iniciar com o Windows) não valem aqui e só confundiriam.
  const nativeApp = !!(window.IPTVKZAndroid || window.webOSSystem || window.PalmSystem);
  const tvSec = h('div.set-section',
    h('h3', nativeApp ? t('Este aparelho') : t('TV e outros aparelhos')),
    h('p', nativeApp
      ? t('O IPTVKZ roda inteiro neste aparelho, sem precisar de computador.')
      : t('Assista na TV pelo navegador dela. Este computador funciona como servidor e precisa ficar ligado.')),
    tvBody);
  page.append(tvSec);

  function renderTv(info) {
    // redesenhar não pode tirar o foco do controle remoto da opção que acabou de mudar
    const focused = TV.on ? [...tvBody.querySelectorAll('.switch')].indexOf(document.activeElement) : -1;
    if (focused >= 0) setTimeout(() => focusEl(tvBody.querySelectorAll('.switch')[focused]), 0);
    tvBody.replaceChildren();
    if (nativeApp) {
      // nada do computador: só o Modo TV, abaixo
    } else if (info.local) {
      const lan = !!S.settings.lanAccess;
      const addrs = info.addresses.filter((a) => !a.virtual);
      const list = addrs.length ? addrs : info.addresses;
      tvBody.append(h('div.pref',
        h('div.lbl', t('Permitir acesso pela rede de casa')),
        h('div.sub', t('Só aparelhos da sua rede (TV, celular). Com isso ligado, o servidor não desliga sozinho.')),
        sw(lan, async (on) => {
          setSetting('lanAccess', on);
          await saveNow('settings').catch(() => {});
          renderTv(await api('/api/info'));
        }, lan ? t('Ligado') : t('Desligado'))));
      if (lan) {
        tvBody.append(h('div.pref', { style: { gridColumn: 'span 2' } },
          h('div.lbl', t('Na TV, abra o navegador e digite:')),
          list.length
            ? list.map((a) => h('div', { style: { font: '700 26px var(--font-display)', color: 'var(--accent)', letterSpacing: '.3px' } },
              `${a.address}:${info.port}`, a.virtual ? h('span.faint', { style: { fontSize: '13px', fontWeight: 400 } }, `  (${a.name})`) : null))
            : h('div.muted', t('Não encontrei este computador na rede. Ele está conectado ao Wi-Fi ou cabo?')),
          h('div.sub', t('Depois, salve nos favoritos do navegador da TV. Se o Windows perguntar se o Node.js pode acessar a rede, permita em “Redes privadas”.')),
          h('div.sub', t('Dica: se o endereço mudar de vez em quando, reserve um IP fixo para este computador no roteador.'))));
      }
      tvBody.append(h('div.pref',
        h('div.lbl', info.desktop ? t('Iniciar com o sistema') : t('Iniciar com o Windows')),
        h('div.sub', info.desktop
          ? t('Abre o IPTVKZ em segundo plano (na bandeja) quando o computador liga. Útil para usar só pela TV.')
          : t('Liga o servidor sozinho quando o computador inicia, sem abrir janela. Útil para usar só pela TV.')),
        sw(!!info.autostart, async (on, input) => {
          try {
            const r = await api('/api/autostart', { method: 'POST', body: JSON.stringify({ on }) });
            input.checked = r.autostart;
          } catch (e) {
            input.checked = !on;
          }
        }, t('Automático'))));
    } else {
      tvBody.append(h('div.pref', h('div.lbl', t('Você está acessando pela rede')),
        h('div.sub', t('As opções de rede e inicialização ficam no computador que roda o IPTVKZ.'))));
    }
    // do PC ou do celular: como levar o app para a TV (na própria TV não faz sentido)
    if (!TV.on || navigator.maxTouchPoints > 0) {
      tvBody.append(h('div.pref',
        h('div.lbl', t('Instalar o IPTVKZ na TV')),
        h('div.sub', fromPlay()
          ? t('Android TV e Google TV instalam pela Google Play; a LG, pela loja da LG.')
          : t('Android TV, Fire TV e TV Box instalam sem cabo e sem loja; a LG, pela loja da LG.')),
        installTvButton()));
    }
    tvBody.append(h('div.pref',
      h('div.lbl', t('Modo TV neste aparelho')),
      h('div.sub', t('Letras maiores e navegação pelas setas e OK do controle remoto. Liga sozinho em TVs.')),
      sw(TV.on, (on) => { setTvMode(on); ctx.refreshNav(); }, t('Modo TV'))));
    // idioma: vale só neste aparelho (como o modo TV); trocar recarrega a tela
    const cur = langSetting();
    tvBody.append(h('div.pref',
      h('div.lbl', t('Idioma'), lang !== 'en' ? ' · Language' : ' · Idioma'),
      h('div.sub', t('Vale só neste aparelho. Automático segue o idioma do aparelho.')),
      h('select.input', { 'aria-label': t('Idioma'), onchange: (e) => setLang(e.target.value) },
        h('option', { value: 'auto', selected: cur === 'auto' }, t('Automático')),
        LANGS.map(([v, l]) => h('option', { value: v, selected: cur === v }, l)))));
  }
  renderTv({ local: S.local !== false, addresses: [], port: location.port || 8787, autostart: false });
  api('/api/info').then(renderTv).catch(() => {});

  // ---------- controle dos pais ----------
  const pc = h('div.pref-grid');
  page.append(h('div.set-section',
    h('h3', t('Controle dos pais')),
    h('p', t('Esconde canais, filmes e séries adultos em todos os aparelhos. Para ver, é preciso o PIN.')),
    pc));
  const rerender = () => ctx.rerender();
  if (!parentalEnabled()) {
    pc.append(h('div.pref',
      h('div.lbl', t('Desativado')),
      h('div.sub', t('Categorias como “Adultos”, “XXX” e “+18” são reconhecidas sozinhas; dá para marcar outras em Categorias.')),
      h('div.row', h('button.btn.small.primary', {
        onclick: async () => {
          const pin = await pinDialog({ title: t('Criar PIN'), text: t('Escolha um PIN de 4 dígitos. Ele será pedido para mostrar conteúdo adulto.'), confirm: true });
          if (!pin) return;
          setSetting('parentalPin', pinHash(pin));
          await saveNow('settings').catch(() => {});
          lockAdult();
          toast(t('Controle dos pais ativado'), 'ok');
          rerender();
        },
      }, ico('lock'), t('Ativar controle dos pais')))));
  } else {
    const locked = adultLocked();
    pc.append(h('div.pref',
      h('div.lbl', locked ? t('Ativo: conteúdo adulto escondido') : t('Liberado neste aparelho')),
      h('div.sub', locked
        ? t('Digite o PIN para mostrar o conteúdo adulto até fechar o app.')
        : t('Fica liberado até você bloquear ou fechar o app. {0} categorias marcadas como adultas.', { 0: adultCatCount() })),
      h('div.row', { style: { flexWrap: 'wrap' } },
        locked
          ? h('button.btn.small.primary', {
            onclick: async () => {
              const pin = await pinDialog({ title: t('Desbloquear'), text: t('Digite o PIN do controle dos pais.'), check: checkPin });
              if (pin && unlockAdult(pin)) { toast(t('Conteúdo adulto liberado neste aparelho'), 'ok'); rerender(); }
            },
          }, ico('unlock'), t('Desbloquear'))
          : h('button.btn.small.primary', { onclick: () => { lockAdult(); toast(t('Bloqueado')); rerender(); } }, ico('lock'), t('Bloquear agora')),
        h('button.btn.small', {
          onclick: async () => {
            const cur = await pinDialog({ title: t('Trocar PIN'), text: t('Primeiro, o PIN atual.'), check: checkPin });
            if (!cur) return;
            const pin = await pinDialog({ title: t('Novo PIN'), text: t('Escolha o novo PIN de 4 dígitos.'), confirm: true });
            if (!pin) return;
            setSetting('parentalPin', pinHash(pin));
            await saveNow('settings').catch(() => {});
            toast(t('PIN trocado'), 'ok');
          },
        }, t('Trocar PIN')),
        h('button.btn.small.ghost', {
          onclick: async () => {
            const pin = await pinDialog({ title: t('Desativar controle dos pais'), text: t('Digite o PIN para desativar.'), check: checkPin });
            if (!pin) return;
            setSetting('parentalPin', null);
            await saveNow('settings').catch(() => {});
            toast(t('Controle dos pais desativado'));
            rerender();
          },
        }, t('Desativar')))),
      S.local !== false ? h('div.pref',
        h('div.lbl', t('Esqueceu o PIN?')),
        h('div.sub', t('Só dá para apagar o PIN neste computador (não pela TV). O controle dos pais será desativado.')),
        h('div.row', h('button.btn.small.ghost', {
          onclick: async () => {
            if (!(await confirmDialog(t('Apagar o PIN'), t('O controle dos pais será desativado e o conteúdo adulto volta a aparecer. Continuar?'), t('Apagar PIN'), true))) return;
            setSetting('parentalPin', null);
            await saveNow('settings').catch(() => {});
            rerender();
          },
        }, t('Apagar PIN')))) : null);
  }

  // ---------- reprodução ----------
  const selectPref = (label, sub, key, options) => {
    const sel = h('select.input', { onchange: (e) => setSetting(key, e.target.value) },
      options.map(([v, l]) => h('option', { value: v, selected: S.settings[key] === v }, l)));
    return h('div.pref', h('div.lbl', label), sub ? h('div.sub', sub) : null, sel);
  };
  const autoNext = h('input', { type: 'checkbox', checked: !!S.settings.autoNext, onchange: (e) => setSetting('autoNext', e.target.checked) });
  page.append(personalizeSection());

  page.append(h('div.set-section',
    h('h3', t('Reprodução')),
    h('p', t('Valem para todas as listas.')),
    h('div.pref-grid',
      selectPref(t('Áudio preferido'), t('Escolhido sozinho quando o stream tem várias faixas.'), 'audioLang',
        [['pt', t('Português')], ['en', t('Inglês')], ['orig', t('Original do arquivo')]]),
      selectPref(t('Legendas'), t('Automático: liga em português quando o áudio não é português.'), 'subMode',
        [['auto', t('Automático')], ['always', t('Sempre em português')], ['off', t('Desligadas')]]),
      selectPref(t('Tamanho da legenda'), null, 'subSize', [['P', t('Pequena')], ['M', t('Média')], ['G', t('Grande')], ['GG', t('Muito grande')]]),
      selectPref(t('Fundo da legenda'), null, 'subBg', [['none', t('Nenhum')], ['shadow', t('Sombra')], ['box', t('Caixa preta')]]),
      selectPref(t('Versão preferida'), t('Quando o filme ou série tem Dublado e Legendado.'), 'versionPref',
        [['Dublado', t('Dublado')], ['Legendado', t('Legendado')], ['Dual áudio', t('Dual áudio')], ['Nacional', t('Nacional')]]),
      h('div.pref', h('div.lbl', t('Próximo episódio')), h('div.sub', t('Começa sozinho depois de 8 segundos.')),
        h('label.switch', autoNext, h('span.tr'), h('span', t('Automático')))))));

  // ---------- sobre ----------
  // Beta: modo de depuração (painel com FPS, travadas, lista e vídeo, em qualquer tela)
  if (isBeta()) {
    page.append(h('div.set-section', h('h3', t('Depuração (Beta)')),
      h('div.pref-grid', h('div.pref',
        h('div.lbl', t('Modo de depuração')),
        h('div.sub', t('Mostra no canto da tela FPS, travadas, memória, a lista e o vídeo, com cores: verde bom, amarelo no limite, vermelho ruim. Vale só neste aparelho.')),
        sw(debugOn(), (on) => setDebug(on), t('Depuração'))))));
  }
  page.append(h('div.set-section',
    h('h3', t('Sobre')),
    (() => {
      const b = buildLabel();
      return h('div.build-info',
        h('div.row', { style: { gap: '10px', alignItems: 'center' } },
          h('b', t('IPTVKZ {short}', { short: b.short })), h('span.build-mode' + (b.dev ? '.dev' : ''), b.mode)),
        b.detail ? h('div.muted.small', b.detail) : null);
    })(),
    h('p', t('Os dados ficam em '), h('code', S.dataDir || 'data/'), '.'),
    h('p.muted', t('O IPTVKZ é só um player: não fornece listas nem conteúdo, e cada usuário responde pelo que adiciona e assiste.')),
    h('div.row', { style: { marginBottom: '12px' } },
      h('button.btn.small', { onclick: () => showTermsDialog() }, ico('file'), t('Termos de uso')),
      reportButton({}, '.btn.small')),
    TV.on ? h('button.btn.small.ghost', {
      onclick: async () => {
        if (await confirmDialog(t('Sair do IPTVKZ?'), t('O aplicativo será fechado nesta TV.'), t('Sair'))) exitApp();
      },
    }, ico('power'), t('Sair do aplicativo')) : h('button.btn.small.ghost', {
      onclick: async () => {
        if (await confirmDialog(t('Fechar o IPTVKZ'), t('Isso encerra o servidor local. Para abrir de novo, use o atalho da área de trabalho.'), t('Fechar'))) {
          await api('/api/quit', { method: 'POST' }).catch(() => {});
          window.close();
        }
      },
    }, ico('power'), t('Fechar o IPTVKZ'))));

  return { el: page };
}
