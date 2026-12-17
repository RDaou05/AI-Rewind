const { contextBridge, ipcRenderer } = require("electron");
const actions = [
  "state",
  "ready",
  "displays",
  "clearChoices",
  "start",
  "resume",
  "pause",
  "stop",
  "search",
  "detail",
  "bookmark",
  "delete",
  "settings",
  "ask",
  "cancel",
];
const api = Object.fromEntries(
  actions.map((name) => [
    name,
    (value) => ipcRenderer.invoke("rewind", name, value),
  ]),
);
api.onUpdate = (handler) =>
  ipcRenderer.on("update", (_, state, change) => handler(state, change));
api.onNavigate = (handler) =>
  ipcRenderer.on("navigate", (_, section) => handler(section));
contextBridge.exposeInMainWorld("rewind", Object.freeze(api));
