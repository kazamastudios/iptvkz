// "Instalar na TV": passo a passo para levar o app à TV, aberto do PC ou do celular. As TVs não aceitam
// instalação mandada pela rede; é a TV que busca o app. Android TV/Fire TV/TV Box: pelo app Downloader, que
// aceita digitar um endereço (o site redireciona /apk para o APK da última versão, ver public/_worker.js).
import { t } from '../core/i18n.js';
import { h, ico, modal } from '../core/util.js';

const SITE = 'iptvkz.kazamastudios.com.br';
const SHORT = `${SITE}/apk`;

// Versão da Google Play: não ensina a instalar o APK de fora da loja (política da Play). A TV instala pela Play.
export const fromPlay = () => !!(window.IPTVKZAndroid && typeof window.IPTVKZAndroid.store === 'function'
  && window.IPTVKZAndroid.store() === 'play');

const PLAY_TVS = {
  android: {
    label: t('Android TV e Google TV'),
    body: () => [
      h('ol.install-steps',
        h('li', t('Na TV, abra a '), h('b', t('Google Play')), t(' e procure por '), h('b', 'IPTVKZ'), '.'),
        h('li', h('b', t('Instale')), t(' e abra o app.')),
        h('li', t('Adicione a sua lista (pelo QR Code fica mais fácil).'))),
      h('p.faint', t('Quem atualiza o app é a própria Google Play.')),
    ],
  },
  lg: {
    label: t('TV LG (webOS)'),
    body: () => [
      h('p', t('Na LG, os apps só entram pela '), h('b', t('LG Content Store')), t('. O IPTVKZ está em análise na loja e aparece lá assim que for aprovado: é só procurar por “IPTVKZ”.')),
    ],
  },
  other: {
    label: t('Samsung e outras'),
    body: () => [
      h('p', t('Ainda não há app do IPTVKZ para essas TVs.')),
      h('p', t('Uma saída é ligar na TV um aparelho com Google TV (TV Box com Google Play ou Chromecast com Google TV) e instalar o IPTVKZ pela Google Play dele.')),
    ],
  },
};

const TVS = {
  android: {
    label: t('Android TV, Google TV, Fire TV, TV Box'),
    body: () => [
      h('ol.install-steps',
        h('li', h('b', t('Instale o app Downloader')), t(' pela loja da TV (Google Play na Android TV, Appstore na Fire TV). É gratuito.')),
        h('li', h('b', t('Abra o Downloader e digite o endereço:')), h('div.install-url', SHORT)),
        h('li', h('b', t('Permita a instalação')), t(': na primeira vez, a TV pede para liberar o Downloader a instalar apps. Libere e confirme “Instalar”.')),
        h('li', t('Abra o '), h('b', 'IPTVKZ'), t(' na lista de apps da TV e adicione a sua lista (pelo QR Code fica mais fácil).'))),
      h('p.faint', t('O endereço baixa sempre a última versão oficial. Depois de instalado, o app se atualiza sozinho.')),
    ],
  },
  lg: {
    label: t('TV LG (webOS)'),
    body: () => [
      h('p', t('Na LG, os apps só entram pela '), h('b', t('LG Content Store')), t('. O IPTVKZ está em análise na loja e aparece lá assim que for aprovado: é só procurar por “IPTVKZ”.')),
      h('p.faint', t('Quem já usa o Modo Desenvolvedor da LG pode instalar o arquivo .ipk, que fica em {SITE}.', { SITE })),
    ],
  },
  other: {
    label: t('Samsung e outras'),
    body: () => [
      h('p', t('Ainda não há app do IPTVKZ para essas TVs.')),
      h('p', t('Duas saídas: uma '), h('b', t('TV Box Android')), t(' ou um Fire TV Stick ligado na TV (aí vale o passo a passo de Android TV), ou abrir o IPTVKZ pelo navegador da TV com este computador ligado (opção “Permitir acesso pela rede de casa”, acima).')),
    ],
  },
};

export function openInstallTv() {
  const TVS_NOW = fromPlay() ? PLAY_TVS : TVS;
  let current = 'android';
  const tabs = h('div.seg.install-tabs');
  const body = h('div.install-body');
  const render = () => {
    tabs.replaceChildren(...Object.entries(TVS_NOW).map(([k, t]) =>
      h('button' + (k === current ? '.on' : ''), { type: 'button', onclick: () => { current = k; render(); } }, t.label)));
    body.replaceChildren(...TVS_NOW[current].body());
  };
  render();
  modal(t('Instalar o IPTVKZ na TV'), h('div', h('p.muted', t('Escolha o tipo da sua TV:')), tabs, body), { wide: true });
}

export const installTvButton = () => h('button.btn', { type: 'button', onclick: openInstallTv }, ico('tv'), t('Instalar na TV'));
