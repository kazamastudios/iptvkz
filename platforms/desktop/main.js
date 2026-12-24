// IPTVKZ para computador (Windows, macOS, Linux): roda o mesmo servidor do IPTVKZ dentro do app
// e mostra a interface numa janela própria. Com o "acesso pela rede" ligado, fechar a janela
// deixa o app na bandeja do sistema para a TV continuar funcionando.
const path = require('path');
const { app, BrowserWindow, Menu, Tray, shell, nativeImage, dialog } = require('electron');
const i18n = require('../../src/server/i18n');
// idioma das janelas do sistema (erro, aviso da bandeja e menu): o do computador, como a interface no modo Automático
const tx = (s, vars) => i18n.t(/^pt/i.test(app.getLocale() || '') ? 'pt' : 'en', s, vars);

const BACKGROUND = process.argv.includes('--background');

// Builds de teste (fora da versão publicada) aparecem como "IPTVKZ Beta", como no Android e na LG.
const APP_NAME = (() => {
  try {
    const info = require('../../src/web/build-info.json');
    return info.channel === 'producao' ? 'IPTVKZ' : 'IPTVKZ Beta';
  } catch {
    return 'IPTVKZ Beta'; // rodando direto pelo código
  }
})();
const BETA = APP_NAME !== 'IPTVKZ';
const WIN_ICO = BETA ? '../../platforms/windows/iptvkz-beta.ico' : '../../platforms/windows/iptvkz.ico';

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Dados do usuário fora da pasta do programa (que é somente leitura depois de instalado).
  process.env.IPTVKZ_DATA = path.join(app.getPath('userData'), 'data');
  process.env.IPTVKZ_KEEPALIVE = '1';
  // FFmpeg que vem com o app (áudio AC3/DTS e MKV): ver scripts/build-desktop.js e src/server/ffmpeg.js
  process.env.IPTVKZ_FFMPEG = path.join(process.resourcesPath || '', 'ffmpeg', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  boot();
}

let win = null;
let tray = null;
let baseUrl = null;
let quitting = false;
let trayHintShown = false;

function iconPath(name) {
  return path.join(__dirname, '..', '..', 'assets', 'brand', name);
}

function boot() {
  const server = require('../../src/server/index.js');

  app.on('second-instance', () => showWindow());
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !server.lanEnabled()) app.quit();
  });
  app.on('activate', () => showWindow());

  app.whenReady().then(async () => {
    if (process.platform === 'darwin') {
      app.dock.setIcon(nativeImage.createFromPath(iconPath(BETA ? 'icon-beta-1024.png' : 'icon-1024.png')));
    } else {
      Menu.setApplicationMenu(null);
    }
    try {
      const { port } = await server.start({
        portFallback: true,
        keepAlive: true,
        pairing: true, // QR para mandar a lista pelo celular (src/server/pairing.js)
        onQuit: () => { quitting = true; app.quit(); },
        autostart: autostartAdapter(),
      });
      baseUrl = `http://127.0.0.1:${port}`;
    } catch (err) {
      dialog.showErrorBox(APP_NAME, tx('Não foi possível iniciar o servidor interno: {0}', { 0: err.message }));
      app.quit();
      return;
    }
    createTray(server);
    if (!BACKGROUND) showWindow();
  });
}

function showWindow() {
  if (!baseUrl) return;
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return;
  }
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: APP_NAME,
    backgroundColor: '#08080b',
    icon: iconPath(process.platform === 'win32' ? WIN_ICO : BETA ? 'icon-beta-1024.png' : 'icon-1024.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.once('ready-to-show', () => win.show());
  // links externos abrem no navegador do sistema
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(baseUrl)) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
  win.on('close', (e) => {
    const server = require('../../src/server/index.js');
    if (!quitting && server.lanEnabled() && process.platform !== 'darwin') {
      // a TV ainda pode estar usando o servidor: some para a bandeja em vez de fechar
      e.preventDefault();
      win.hide();
      if (tray && !trayHintShown && process.platform === 'win32') {
        trayHintShown = true;
        tray.displayBalloon({
          title: tx('IPTVKZ continua ligado'),
          content: tx('O acesso pela rede está ligado, então o servidor segue rodando para a TV. Use o ícone na bandeja para abrir ou sair.'),
          iconType: 'info',
        });
      }
    }
  });
  win.on('closed', () => { win = null; });
  win.loadURL(baseUrl + '/');
}

function createTray() {
  if (process.platform === 'darwin') return; // no Mac o Dock já faz esse papel
  // No Windows o .ico já traz cada tamanho desenhado para a bandeja.
  const img = process.platform === 'win32'
    ? nativeImage.createFromPath(iconPath(WIN_ICO))
    : nativeImage.createFromPath(iconPath(BETA ? 'icon-small-beta-64.png' : 'icon-small-64.png')).resize({ width: 22, height: 22 });
  tray = new Tray(img);
  tray.setToolTip(APP_NAME);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: tx('Abrir IPTVKZ'), click: () => showWindow() },
    { type: 'separator' },
    { label: tx('Sair'), click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', () => showWindow());
}

// "Iniciar com o sistema": no Windows/macOS usa o recurso nativo; abre em segundo plano.
function autostartAdapter() {
  const supported = process.platform === 'win32' || process.platform === 'darwin';
  return {
    get: () => supported && app.getLoginItemSettings({ args: ['--background'] }).openAtLogin,
    set: async (on) => {
      if (!supported) throw new Error('Disponível só no Windows e no macOS.');
      app.setLoginItemSettings({ openAtLogin: on, openAsHidden: on, args: ['--background'] });
      return app.getLoginItemSettings({ args: ['--background'] }).openAtLogin;
    },
  };
}
