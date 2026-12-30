const { app, BrowserWindow, globalShortcut, Menu, ipcMain } = require("electron");
const path = require("path");

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1160,
    height: 740,
    minWidth: 760,
    minHeight: 560,
    frame: false,                    // 无系统边框，使用页面内自绘标题栏
    backgroundColor: "#0f1020",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.js"),
    },
    show: false,
  });

  // 打包后加载应用目录内的 index.html；开发模式回退到上级目录
  const fs = require("fs");
  const localIndex = path.join(__dirname, "index.html");
  win.loadFile(fs.existsSync(localIndex) ? localIndex : path.join(__dirname, "..", "index.html"));
  win.once("ready-to-show", () => win.show());

  win.on("closed", () => { win = null; });
}

ipcMain.on("window-control", (e, cmd) => {
  if (!win) return;
  if (cmd === "min") win.minimize();
  else if (cmd === "max") win.isMaximized() ? win.unmaximize() : win.maximize();
  else if (cmd === "close") win.close();
});

// 全局媒体键：即使播放器在后台也能控制
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();

  try {
    globalShortcut.register("MediaPlayPause", () => win && win.webContents.executeJavaScript("togglePlay()"));
    globalShortcut.register("MediaNextTrack", () => win && win.webContents.executeJavaScript("nextTrack()"));
    globalShortcut.register("MediaPreviousTrack", () => win && win.webContents.executeJavaScript("prevTrack()"));
  } catch (e) { /* 部分键盘无媒体键，忽略 */ }

  app.on("activate", () => { if (!win) createWindow(); });
});

app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => globalShortcut.unregisterAll());
