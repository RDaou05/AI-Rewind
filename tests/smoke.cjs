// Uses the production main process with a synthetic source. No desktop pixels
// or window lists are accessed. The harness is never included in packages.
const { app, BrowserWindow, dialog, powerMonitor } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { Jobs } = require("../app/jobs.cjs");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "rewind-check-"));
app.setPath("userData", root);
app.setName("Rewind Test");
app.on("quit", () => fs.rmSync(root, { recursive: true, force: true }));
dialog.showErrorBox = (title, message) => {
  console.error(title, message);
  process.exitCode = 1;
};
dialog.showMessageBox = async () => ({ response: 1 });
const sample = JSON.parse(execFileSync("build/capture", ["selftest"]));
const source = {
  app: "TextEdit",
  title: "Orchard Report",
  bundle: "com.apple.TextEdit",
  pid: 15,
  id: 10,
};
Jobs.prototype.capture = async function (mode) {
  if (mode === "list")
    return [source, { ...source, bundle: "com.apple.Safari", id: 22 }];
  return { ...sample, id: "10" };
};
powerMonitor.getSystemIdleTime = () => 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test) {
  for (let n = 0; n < 260; n++) {
    if (await test()) return;
    await sleep(100);
  }
  throw Error("Timed out: " + test);
}
let main;
app.on("browser-window-created", (_, w) => {
  if (main) return;
  main = w;
  main.webContents.on("console-message", (event) => {
    if (event.level === "error" && !event.message.includes("rewind.invalid"))
      console.error(event.message);
  });
  main.webContents.once("did-finish-load", () =>
    run()
      .then(() => {
        console.log("PASS Electron smoke");
        app.quit();
      })
      .catch((e) => {
        console.error(e);
        app.exit(1);
      }),
  );
});
async function run() {
  const evaluate = (js) => main.webContents.executeJavaScript(js);
  const exists = (selector) =>
    evaluate("!!document.querySelector(" + JSON.stringify(selector) + ")");
  const click = (selector) =>
    evaluate(
      "document.querySelector(" + JSON.stringify(selector) + ").click()",
    );
  const wait = (selector) => until(() => exists(selector));
  const shot = async (name) => {
    await sleep(300);
    fs.writeFileSync(
      "build/" + name + ".png",
      (await main.webContents.capturePage()).toPNG(),
    );
  };
  await wait("#begin");
  assert.equal(
    await evaluate("window.rewind.state().then(s=>s.active)"),
    false,
  );
  assert.equal(await evaluate("typeof window.require"), "undefined");
  console.log(
    "Idle process working set (MiB)",
    app
      .getAppMetrics()
      .map((p) => [p.type, Math.round(p.memory.workingSetSize / 1024)]),
  );
  await until(() =>
    evaluate(
      'document.getElementById("tools").hidden && document.querySelector("#empty img")?.naturalWidth>0',
    ),
  );
  await shot("first");
  await click("#begin");
  await wait("#choices input");
  assert.equal(
    await evaluate('document.querySelectorAll("#choices input").length'),
    1,
  );
  await click("#choices input");
  await click("#start");
  await wait("#stop");
  const lamp = BrowserWindow.getAllWindows().find((w) => w !== main);
  assert(lamp.isVisible());
  await wait("#shot");
  await lamp.webContents.executeJavaScript(
    'document.querySelector("button").click()',
  );
  await until(() => !lamp.isVisible());
  await shot("history");
  await click("#text");
  assert.match(
    await evaluate('document.querySelector("#ocr").textContent'),
    /ORCHARD/,
  );
  const search = async (q, mode) => {
    await evaluate(
      'document.getElementById("search").value=' +
        JSON.stringify(q) +
        ';document.getElementById("mode").value=' +
        JSON.stringify(mode) +
        ';document.getElementById("mode").dispatchEvent(new Event("change"))',
    );
  };
  await search("absolutelyabsent", "keyword");
  await wait("#clear");
  await search("ORCHARD", "keyword");
  await wait("#shot");
  await search("missingword", "keyword");
  await wait("#clear");
  await search("fruit trees in the orchard", "semantic");
  await wait("#shot");
  await search("", "keyword");
  await sleep(150);
  await click("#star");
  await wait("#star.active");
  await click("[data-nav=bookmarks]");
  await wait(".moment");
  await click("[data-nav=ask]");
  await evaluate(
    'document.querySelector("#question").value="What year is the Orchard Report?"',
  );
  await click("#send");
  await wait(".ref");
  assert.match(
    await evaluate('document.querySelector(".answer").textContent'),
    /2026/,
  );
  await click(".ref");
  await wait("#remove");
  await click("#remove");
  await wait("#begin");
  assert.equal(await evaluate("window.rewind.state().then(s=>s.count)"), 0);
  await click("[data-nav=settings]");
  await shot("settings");
  assert(
    !fs
      .readFileSync(path.join(root, "Private", "history.sqlite"))
      .includes("ORCHARD"),
  );
  assert.equal(
    await evaluate('fetch("https://rewind.invalid/").then(()=>true,()=>false)'),
    false,
  );
}
setTimeout(() => {
  console.error("Smoke timeout");
  app.exit(1);
}, 60000).unref();
require("../app/main.cjs");
