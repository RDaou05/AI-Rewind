const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { Vault } = require("../app/vault.cjs");
const { answer } = require("../app/jobs.cjs");

const appQuestion = "what was my most recently opened app";
const promptQuestion = "What was my most recent AI prompt to codex";
function setup(t) {
  const v = new Vault(":memory:", randomBytes(32));
  t.after(() => v.close());
  const now = Date.now();
  return {
    add: (offset, text, extra = {}) =>
      v.add(
        {
          app: "Display 1",
          title: "Main · 1920 × 1080",
          at: now + offset,
          session: "a",
          text,
          ...extra,
        },
        Buffer.from("fixture"),
      ),
    ask: (q, filters) =>
      answer(
        v,
        {
          infer: async (mode, prompt) => {
            assert.equal(mode, "ask");
            return prompt
              .split("Screen:\n")[1]
              .split("\n\n")[0]
              .split(" File ")[0]
              .replace(/^User: /, "");
          },
        },
        q,
        filters,
      ),
    now,
    v,
  };
}

test("newest menu bar wins across displays, ignores Rewind and follows deletion", async (t) => {
  const { add, ask, v } = setup(t);
  const older = add(-5000, "Notes File Edit View");
  const latest = add(-1000, "Safari File Edit View", { app: "Display 2" });
  add(0, "AIRewind File Edit View");
  const result = await ask(appQuestion);
  assert.match(result.text, /Safari/);
  assert.equal(result.refs[0].id, latest);
  assert.equal((await ask("What app was I just using?")).refs[0].id, latest);
  v.remove([latest]);
  assert.equal((await ask(appQuestion)).refs[0].id, older);
});

test("older snapshots can show a menu bar but cannot prove a launch", async (t) => {
  const { add, ask } = setup(t);
  add(-2000, "Finder\nFile\nEdit\nView\nGo");
  const id = add(-1000, "Google Chrome File Edit View History Bookmarks");
  add(0, "I opened a file in Foo app yesterday.");
  const r = await ask(appQuestion);
  assert.match(r.text, /Google Chrome/);
  assert.match(r.text, /menu bar/i);
  assert.equal(r.refs[0].id, id);
  assert.doesNotMatch(r.text, /Display 1 was/);
});

test("latest Codex prompt prioritizes visible user turns, not ranking or echoed questions", async (t) => {
  const { add, ask, v } = setup(t);
  for (let i = 0; i < 8; i++)
    add(
      -20000 - i,
      "Codex\nYou: Old most recent AI prompt to codex\nAssistant: Done",
    );
  const id = add(
    -2000,
    "Codex\n" +
      "earlier text\n".repeat(90) +
      "You: Create the report\nAssistant: Done\nYou\nFix the empty CSV export\nCodex\nWorking…",
  );
  add(-1000, "Ask Rewind\nYou: " + promptQuestion);
  add(0, "Codex prompt examples online, not a chat");
  const r = await ask(promptQuestion);
  assert.match(r.text, /Fix the empty CSV export/);
  assert.doesNotMatch(r.text, /Working|Create the report/);
  assert.equal(r.refs[0].id, id);
  v.remove([id]);
  assert.doesNotMatch((await ask(promptQuestion)).text, /Fix the empty/);
});

test("recent lookups obey session and date filters and admit missing evidence", async (t) => {
  const { add, ask, now } = setup(t);
  add(-9000, "Codex\nUser: Show receipts", { session: "b" });
  add(-3000, "Codex\nAssistant: Deploy everything\nAsk a follow-up");
  add(-1000, "unrelated");
  assert.equal((await ask(promptQuestion, { session: "b" })).refs.length, 1);
  const r = await ask(promptQuestion, { from: now - 5000 });
  assert.doesNotMatch(r.text, /Deploy|Show receipts|I don.t know/i);
  assert.equal(r.refs.length, 1);
  assert.match((await ask(appQuestion)).text, /couldn’t read/);
});

test("the local model cannot substitute an invented prompt", async (t) => {
  const { add, v } = setup(t);
  add(0, "Codex\nYou: Please sort the table\nAssistant: Done");
  const r = await answer(
    v,
    { infer: async () => "Delete the table" },
    promptQuestion,
  );
  assert.doesNotMatch(r.text, /Delete the table/);
  assert.equal(r.refs[0].excerpt, "Please sort the table");
});

test("unlabelled chat requests are marked as uncertain and must match the OCR", async (t) => {
  const { add, v } = setup(t);
  add(0, "Codex\nCan you fix the dark mode colors?\nAsk a follow-up");
  const r = await answer(
    v,
    { infer: async () => "Can you fix the dark mode colors?" },
    promptQuestion,
  );
  assert.match(r.text, /possible prompt/);
  assert.equal(r.refs[0].excerpt, "Can you fix the dark mode colors?");
});

test("general recent searches strip time modifiers, order by time and explain model uncertainty", async (t) => {
  const { add, v } = setup(t);
  add(-1000, "invoice invoice invoice invoice");
  const id = add(0, "recent work on the invoice");
  const r = await answer(
    v,
    {
      embed: async (q) => {
        assert.equal(q, "invoice");
        return [1, 0];
      },
      infer: async () => "I don't know.",
    },
    "Find my most recent invoice",
  );
  assert.equal(r.refs[0].id, id);
  assert.match(r.text, /related snapshots/);
});

test("a model fragment selects the complete visible message and cannot change its spelling", async (t) => {
  const { add, v } = setup(t);
  add(0, "Codex\nYou: Please fix Safari fullscreen\nAssistant: Done");
  const r = await answer(
    v,
    { infer: async () => ": fullscreen." },
    promptQuestion,
  );
  assert.match(r.text, /“Please fix Safari fullscreen”/);
  assert.equal(r.refs[0].excerpt, "Please fix Safari fullscreen");
});

test("a model-added period does not obscure a matching unlabelled line", async (t) => {
  const { add, v } = setup(t);
  add(
    0,
    "Codex\nEarlier conversation title\nI need the app to work on both screens\nAsk a follow-up",
  );
  const r = await answer(
    v,
    { infer: async () => "I need the app to work on both screens." },
    promptQuestion,
  );
  assert.equal(r.refs[0].excerpt, "I need the app to work on both screens");
  assert.match(r.text, /possible prompt/);
});
