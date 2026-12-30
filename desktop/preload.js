const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("nebula", {
  control: (cmd) => ipcRenderer.send("window-control", cmd),
});
