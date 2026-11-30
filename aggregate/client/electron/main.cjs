const { app, BrowserWindow, shell, session } = require("electron");
const path = require("node:path");

app.whenReady().then(() => {
  // The renderer can use web APIs but has no Node or Electron bridge.
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, _permission, callback) => callback(false),
  );
  const createWindow = () => {
    const win = new BrowserWindow({
      width: 1380,
      height: 900,
      minWidth: 390,
      minHeight: 640,
      backgroundColor: "#f8f9f5",
      title: "墨合 Moko",
      autoHideMenuBar: true,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
      },
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith("https://")) shell.openExternal(url);
      return { action: "deny" };
    });
    win.webContents.on("will-navigate", (event, url) => {
      if (url !== win.webContents.getURL()) event.preventDefault();
    });
    win.loadFile(path.join(__dirname, "../dist/index.html"));
  };
  createWindow();
  app.on("activate", () => {
    if (!BrowserWindow.getAllWindows().length) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
