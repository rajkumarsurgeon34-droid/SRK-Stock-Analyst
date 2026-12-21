// SRK Stock Analyst — Windows 11 desktop app (Electron)
const { app, BrowserWindow, ipcMain, protocol, net, shell } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

// Network requests go through the main process (no browser CORS limits)
ipcMain.handle('srk-http', async (_e, req) => {
  const r = await fetch(req.url, { method: req.method || 'GET', headers: req.headers, body: req.body });
  return { status: r.status, text: await r.text() };
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1100, height: 820, minWidth: 380, backgroundColor: '#0b1220', title: 'SRK Stock Analyst',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.loadURL('app://srk/index.html');
}

app.whenReady().then(() => {
  const root = path.join(__dirname, '..', 'www');
  protocol.handle('app', req => {
    const p = decodeURIComponent(new URL(req.url).pathname);
    const file = path.normalize(path.join(root, p));
    if (!file.startsWith(root)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
