const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("a duplicate launch exits before readiness without touching global shortcuts", () => {
  const app = Object.assign(new EventEmitter(), {
    commandLine: { appendSwitch() {} },
    requestSingleInstanceLock: () => false,
    isReady: () => false,
    quit() {
      this.emit("before-quit");
      this.emit("will-quit");
      this.exited = true;
    },
  });
  const electron = {
    app,
    globalShortcut: {
      unregister() {
        assert.fail("shortcut API called before app readiness");
      },
    },
  };
  const file = path.resolve(__dirname, "../app/main.cjs");
  vm.runInNewContext(readFileSync(file, "utf8"), {
    __dirname: path.dirname(file),
    process: { umask() {} },
    require(name) {
      if (name === "electron") return electron;
      if (name.startsWith("node:")) return require(name);
      return {};
    },
  });
  assert.equal(app.exited, true);
});
