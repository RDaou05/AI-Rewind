const { ipcRenderer } = require("electron");
window.addEventListener("DOMContentLoaded", () => {
  document
    .getElementById("stop")
    .addEventListener("click", () => ipcRenderer.send("stop-now"));
  document
    .getElementById("pause")
    .addEventListener("click", () => ipcRenderer.send("pause-now"));
});
