const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  globalShortcut,
  powerMonitor,
  safeStorage,
  dialog,
  session,
  screen,
  nativeImage,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const { Vault, keyFor, settings } = require("./vault.cjs");
const { Jobs, answer } = require("./jobs.cjs");
const { Recorder } = require("./recorder.cjs");

process.umask(0o077);
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("disable-component-update");
app.commandLine.appendSwitch("disable-http-cache");
app.commandLine.appendSwitch("disable-breakpad");
const root = app.isPackaged
  ? path.join(process.resourcesPath, "engine")
  : path.resolve(__dirname, "../build");
const page = path.join(__dirname, "ui/index.html");
let win,
  lamp,
  tray,
  vault,
  jobs,
  rec,
  shortcut = false,
  quitting = false,
  locked = false,
  revision = 0;
const hotkey = "Command+Shift+F8";
function state() {
  return {
    active: rec.active,
    status: rec.status,
    approved: rec.sources.map((s) => s.app + " — " + s.title),
    shortcut,
    config: vault.config,
    count: vault.items.size,
    bytes: vault.bytes,
  };
}
function show(section) {
  if (locked) return;
  win.show();
  win.focus();
  if (section) win.webContents.send("navigate", section);
}
function invalidate() {
  revision++;
  for (const name of ["question", "ask", "query", "read-menu"])
    jobs.cancel(name);
}
function update(change) {
  if (quitting) return;
  if (change === "purged") {
    invalidate();
    rec.previous = {};
  }
  if (rec.active) {
    if (!lamp.isVisible()) lamp.showInactive();
  } else lamp.hide();
  tray.setTitle(rec.active ? " REC" : "");
  tray.setToolTip("AI Rewind · " + rec.status);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: rec.status, enabled: false },
      {
        label: rec.active
          ? "Pause recording"
          : rec.sources.length
            ? "Resume recording"
            : "Record all displays…",
        click: () =>
          rec.active
            ? rec.pause()
            : rec.sources.length
              ? resume()
              : show("record"),
      },
      {
        label: "End session",
        enabled: !!rec.sources.length,
        click: () => rec.pause(true),
      },
      { type: "separator" },
      ...["Timeline", "Search", "Settings"].map((label) => ({
        label,
        click: () => show(label.toLowerCase()),
      })),
      { type: "separator" },
      { label: "Quit AI Rewind", role: "quit" },
    ]),
  );
  win.webContents.send("update", state(), change);
}
function resume() {
  if (!locked && shortcut && !lamp.isDestroyed()) rec.resume();
}
function restrictedWindow(opts, preload) {
  const w = new BrowserWindow({
    ...opts,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, preload),
      partition: "rewind",
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      devTools: false,
      spellcheck: false,
      webSecurity: true,
    },
  });
  w.setContentProtection(true);
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  w.webContents.on("render-process-gone", () => {
    if (!quitting) app.quit();
  });
  return w;
}
async function confirm(message, detail, label = "Delete") {
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    message,
    detail,
    buttons: ["Cancel", label],
    defaultId: 0,
    cancelId: 0,
  });
  return response === 1;
}
function filter(input = {}) {
  const f = {
    q: String(input.q || "")
      .trim()
      .slice(0, 400),
    mode: input.mode === "semantic" ? "semantic" : "keyword",
    star: !!input.star,
  };
  for (const name of ["app", "session"])
    if (typeof input[name] === "string") f[name] = input[name];
  for (const name of ["from", "to"])
    if (Number.isFinite(input[name])) f[name] = input[name];
  return f;
}
async function action(name, value) {
  switch (name) {
    case "ready":
      if (!timelineReady) {
        timelineReady = true;
        reportReady();
      }
      return;
    case "state":
      return state();
    case "displays":
      return rec.list();
    case "clearChoices":
      rec.clearChoices();
      return;
    case "start":
      if (!shortcut || lamp.isDestroyed() || !(await rec.start(value)))
        throw Error();
      return state();
    case "resume":
      resume();
      return state();
    case "pause":
      rec.pause();
      return state();
    case "stop":
      rec.pause(true);
      return state();
    case "detail":
      return vault.detail(value);
    case "bookmark":
      vault.bookmark(value);
      update("bookmark");
      return;
    case "search": {
      const f = filter(value);
      const epoch = revision;
      const vector =
        f.q && f.mode === "semantic" ? await jobs.embed(f.q) : null;
      if (epoch !== revision) throw Error();
      const list = vault.find(f, vector);
      const apps = new Set(),
        sessions = new Map();
      for (const item of vault.items.values()) {
        apps.add(item.app);
        if (!sessions.has(item.session)) sessions.set(item.session, item.at);
      }
      return {
        list,
        apps: [...apps].sort(),
        sessions: [...sessions].reverse(),
      };
    }
    case "ask": {
      const epoch = revision;
      const q = String(value.q).trim().slice(0, 400);
      if (!q) throw Error();
      const result = await answer(vault, jobs, q, filter(value.filters));
      if (epoch !== revision) throw Error();
      return result;
    }
    case "cancel":
      jobs.cancel("read-menu");
      jobs.cancel("question");
      jobs.cancel("ask");
      return;
    case "settings": {
      const cfg = settings(value);
      if (
        (cfg.days < vault.config.days ||
          cfg.gigabytes < vault.config.gigabytes) &&
        vault.items.size &&
        !(await confirm(
          "Apply shorter storage limits?",
          "Older moments beyond the new limits will be permanently deleted.",
          "Apply",
        ))
      )
        return false;
      rec.pause(true);
      const removed = vault.save(cfg);
      update(removed ? "purged" : "settings");
      return true;
    }
    case "delete": {
      const { scope, id, from, to } = value;
      const item = vault.items.get(id);
      let ids;
      if (scope === "all") ids = [...vault.items.keys()];
      else if (scope === "moment" && item) ids = [id];
      else if (scope === "session" && item)
        ids = vault.find({ session: item.session }).map((r) => r.id);
      else if (
        scope === "period" &&
        Number.isFinite(from) &&
        Number.isFinite(to) &&
        from <= to
      )
        ids = vault.find({ from, to }).map((r) => r.id);
      else throw Error();
      if (!ids.length) return "empty";
      if (rec.active) rec.pause();
      if (
        !(await confirm(
          "Delete " +
            ids.length +
            " saved moment" +
            (ids.length === 1 ? "" : "s") +
            "?",
          "This ends the session and removes the selected images, text, bookmarks and search data. This cannot be undone.",
        ))
      )
        return false;
      rec.pause(true);
      if (scope === "all") ids = [...vault.items.keys()];
      vault.remove(ids);
      update("purged");
      return true;
    }
    default:
      throw Error();
  }
}

let startupStage = "app initialization";
let timelineReady = false;
function reportReady() {
  if (
    timelineReady &&
    win?.isVisible() &&
    !quitting &&
    app.commandLine.hasSwitch("verify-startup")
  ) {
    console.info("AI Rewind timeline ready");
  }
}

async function boot() {
  startupStage = "creating the private storage folder";
  const dir = path.join(app.getPath("userData"), "Private");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  startupStage = "opening the Keychain-protected vault key";
  const key = await keyFor(dir, safeStorage);
  if (quitting) {
    key.fill(0);
    return;
  }
  startupStage = "opening the encrypted history and rebuilding search";
  vault = new Vault(path.join(dir, "history.sqlite"), key);
  startupStage = "initializing desktop controls";
  jobs = new Jobs(root);
  rec = new Recorder(vault, jobs, powerMonitor, update);
  const s = session.fromPartition("rewind");
  s.setPermissionRequestHandler((_, __, cb) => cb(false));
  s.setPermissionCheckHandler(() => false);
  s.webRequest.onBeforeRequest((details, cb) =>
    cb({
      cancel:
        !details.url.startsWith("file:") && !details.url.startsWith("data:"),
    }),
  );
  win = restrictedWindow(
    {
      width: 1220,
      height: 805,
      minWidth: 940,
      minHeight: 640,
      title: "AI Rewind",
      titleBarStyle: "hiddenInset",
      backgroundColor: "#fafaf6",
    },
    "preload.cjs",
  );
  const area = screen.getPrimaryDisplay().workArea;
  lamp = restrictedWindow(
    {
      width: 304,
      height: 40,
      x: area.x + area.width - 324,
      y: area.y + 18,
      frame: false,
      alwaysOnTop: true,
      resizable: false,
      closable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      backgroundColor: "#212e2d",
    },
    "lamp.cjs",
  );
  lamp.setAlwaysOnTop(true, "floating");
  lamp.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  lamp.on("hide", () => {
    if (rec.active && !quitting) rec.pause();
  });
  win.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  for (const event of ["display-added", "display-removed"])
    screen.on(event, () => {
      if (rec.sources.length || rec.pending)
        rec.pause(true, "Displays changed · start a new session");
      const work = screen.getPrimaryDisplay().workArea;
      lamp.setPosition(work.x + work.width - 324, work.y + 18);
    });
  ipcMain.on("stop-now", (e) => {
    if (e.sender === lamp.webContents) rec.pause(true);
  });
  ipcMain.on("pause-now", (e) => {
    if (e.sender === lamp.webContents) rec.pause();
  });
  ipcMain.handle("rewind", async (e, name, value) => {
    if (
      e.sender !== win.webContents ||
      e.senderFrame !== win.webContents.mainFrame ||
      e.senderFrame.url !== pathToFileURL(page).href ||
      locked
    )
      throw Error("Unavailable");
    try {
      return await action(name, value);
    } catch (error) {
      throw Error(
        name === "start" && error.code === 3
          ? "Allow Screen & System Audio Recording in System Settings → Privacy & Security, then reopen AI Rewind."
          : "Operation unavailable. Check access or storage and try again.",
      );
    }
  });
  const icon = nativeImage.createFromPath(
    path.join(__dirname, "ui/trayTemplate.png"),
  );
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  shortcut = globalShortcut.register(hotkey, () => rec.pause(true));
  if (!shortcut) rec.status = "Stop shortcut unavailable";
  for (const event of ["lock-screen", "suspend", "user-did-resign-active"])
    powerMonitor.on(event, () => {
      locked = true;
      rec.pause(true);
      jobs.stop();
      invalidate();
      win.hide();
      win.webContents.reload();
    });
  for (const event of ["unlock-screen", "resume", "user-did-become-active"])
    powerMonitor.on(event, () => {
      locked = false;
      win.webContents.reload();
    });
  setInterval(() => {
    try {
      if (vault.purge()) update("purged");
    } catch {
      rec.pause(true, "Check storage");
    }
  }, 60000).unref();
  app.on("hide", () => {
    if (rec.active) rec.pause();
  });
  app.on("activate", () => show());
  app.on("second-instance", () => show());
  startupStage = "loading the recording indicator";
  await lamp.loadFile(path.join(__dirname, "ui/lamp.html"));
  if (quitting || lamp.isDestroyed()) return;
  startupStage = "loading the timeline";
  await win.loadFile(page);
  if (quitting || win.isDestroyed()) return;
  update();
  show();
  reportReady();
}
app.on("before-quit", () => {
  quitting = true;
  rec?.pause(true);
  jobs?.stop();
  // A second instance quits before Electron is ready and owns no shortcut.
  if (shortcut && app.isReady()) globalShortcut.unregister(hotkey);
  lamp?.destroy();
});
app.once("will-quit", () => vault?.close());
if (!app.requestSingleInstanceLock()) app.quit();
else
  app
    .whenReady()
    .then(boot)
    .catch((error) => {
      if (
        quitting ||
        (error.code === "ERR_ABORTED" &&
          (lamp?.isDestroyed() || win?.isDestroyed()))
      )
        return;
      console.error("AI Rewind startup failed while " + startupStage);
      dialog.showErrorBox(
        "AI Rewind could not start",
        "An error occurred while " +
          startupStage +
          ". Your existing history has not been reset.",
      );
      app.quit();
    });
