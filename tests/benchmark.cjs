const { Vault, dot } = require("../app/vault.cjs");
const { Jobs, answer } = require("../app/jobs.cjs");
const fs = require("node:fs");
const os = require("node:os");
const assert = require("node:assert/strict");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rewind-bench-"));
  const file = path.join(root, "history.sqlite");
  const key = randomBytes(32);
  const jobs = new Jobs(process.env.REWIND_BENCH_ENGINE || "build");
  try {
    const sample = await jobs.capture("selftest");
    const picture = Buffer.from(sample.image, "base64");
    const text =
      "Orchard project. " +
      sample.text +
      " Apple harvest and fruit production.";
    const vector = await jobs.embed(text);
    const meaning = await jobs.embed("ripening pears");
    const different = await jobs.embed("network error");
    assert(dot(vector, meaning) > dot(vector, different));
    const record = {
      text,
      app: "TextEdit",
      title: "Orchard Project",
      session: "s",
      star: false,
      vector,
    };
    const v = new Vault(file, Buffer.from(key));
    const now = Date.now();
    console.time("1000 inserts");
    for (let n = 0; n < 1000; n++)
      v.add(
        {
          ...record,
          at: now - (1000 - n) * 10000,
          session: String(n % 10),
          text: text + " " + n,
        },
        picture,
      );
    console.timeEnd("1000 inserts");
    v.close();
    console.time("restart");
    const db = new Vault(file, key);
    console.timeEnd("restart");
    console.time("keyword");
    assert.equal(db.find({ q: "harvest", session: "1" }).length, 100);
    console.timeEnd("keyword");
    console.time("semantic");
    assert.equal(
      db.find({ q: "apples", mode: "semantic" }, vector).length,
      1000,
    );
    console.timeEnd("semantic");
    console.time("answer");
    const result = await answer(
      db,
      jobs,
      "Which year appears on the Orchard report?",
    );
    console.timeEnd("answer");
    assert.match(result.text, /2026/);
    assert.equal(result.refs.length, 5);
    console.log("Database bytes", fs.statSync(file).size);
    console.time("delete all");
    db.remove([...db.items.keys()]);
    console.timeEnd("delete all");
    db.close();
    console.log("Empty database bytes", fs.statSync(file).size);
  } finally {
    jobs.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
}
run();
