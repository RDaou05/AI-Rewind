// Offline integration test. Only generated text and images in an in-memory vault.
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const path = require("node:path");
const sharp = require("sharp");
const { Vault } = require("../app/vault.cjs");
const { Jobs, answer } = require("../app/jobs.cjs");

async function main() {
  const v = new Vault(":memory:", randomBytes(32));
  const jobs = new Jobs(
    path.resolve(process.env.REWIND_BENCH_ENGINE || "build"),
  );
  const image = await sharp(
    Buffer.from(
      '<svg width="1920" height="1080" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/><text x="40" y="21" style="font: bold 18px Helvetica">Safari    File    Edit    View    History    Window    Help</text></svg>',
    ),
  )
    .jpeg()
    .toBuffer();
  const screen = {
    app: "Display 1",
    title: "Main · 1920 × 1080",
    session: "test",
    at: Date.now(),
  };
  v.add(
    {
      ...screen,
      at: screen.at - 20000,
      text: "Codex\nYou: Old message\nAssistant: Done",
    },
    image,
  );
  const id = v.add(
    {
      ...screen,
      text: "Codex\nUser: Fix the empty CSV export\nAssistant: I will investigate",
    },
    image,
  );
  for (const [q, expected] of [
    ["What was my most recent AI prompt to codex", /Fix the empty CSV export/],
    ["what was my most recently opened app", /Safari/],
  ]) {
    const r = await answer(v, jobs, q);
    console.log(q, r.text);
    assert.match(r.text, expected);
    assert.equal(r.refs[0].id, id);
  }
  let index = 0;
  for (const message of [
    "Please fix Safari fullscreen",
    "I need the app to work on both screens",
    "Fix everything in dark mode",
  ]) {
    v.add(
      {
        ...screen,
        at: screen.at + ++index,
        text: "Codex\n" + message + "\nAsk a follow-up",
      },
      image,
    );
    const result = await answer(
      v,
      jobs,
      "What was my most recent AI prompt to codex",
    );
    assert.equal(result.refs[0].excerpt, message);
    assert(result.text.includes("“" + message + "”"));
  }
  console.log(
    "PASS full visible lines for three additional unlabelled prompts",
  );
  v.close();
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
