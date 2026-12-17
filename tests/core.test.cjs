const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { Vault, keyFor, settings, defaults } = require("../app/vault.cjs");
const { excluded, canSample } = require("../app/policy.cjs");
const { Recorder } = require("../app/recorder.cjs");
const { interpret, answer, sample } = require("../app/jobs.cjs");
const source = {
  id: 11,
  app: "TextEdit",
  bundle: "com.apple.TextEdit",
  title: "Orchard research",
};
const record = {
  app: source.app,
  title: source.title,
  at: Date.now(),
  text: "Purple plums are ripe",
  vector: [0.11234567, 0.98234567],
  star: false,
  session: "session-unique",
};
const picture = Buffer.from("unique-jpeg-data");
function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rewind-unit-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
function memory(t) {
  const v = new Vault(":memory:", randomBytes(32));
  t.after(() => v.close());
  return v;
}
test("encrypted persistence, memory FTS rebuild and bookmark survival", (t) => {
  const file = path.join(temp(t), "history.sqlite");
  const key = randomBytes(32);
  let v = new Vault(file, Buffer.from(key));
  const id = v.add(record, picture);
  v.bookmark(id);
  v.save({ ...defaults, exclude: "hidden-client" });
  v.close();
  const bytes = fs.readFileSync(file);
  for (const marker of [
    picture,
    record.title,
    record.text,
    record.session,
    record.app,
    "0.11234567",
    "hidden-client",
    String(record.at),
  ])
    assert.equal(bytes.includes(marker), false);
  v = new Vault(file, key);
  assert.equal(v.find({ q: '"purple plums"', star: true })[0].id, id);
  assert.equal(v.config.exclude, "hidden-client");
  assert.equal(v.detail(id).image, picture.toString("base64"));
  v.close();
});
test("tampered ciphertext and swapping between rows are rejected", (t) => {
  const v = memory(t);
  const a = v.add(record, picture),
    b = v.add(record, picture);
  v.db
    .prepare(
      "UPDATE moments SET picture=(SELECT picture FROM moments WHERE id=?) WHERE id=?",
    )
    .run(a, b);
  assert.throws(() => v.detail(b));
  v.db.prepare("UPDATE moments SET info=zeroblob(128) WHERE id=?").run(a);
  assert.throws(() => v.detail(a));
});
test("missing Keychain and missing wrapped keys fail closed", async (t) => {
  const root = temp(t);
  await assert.rejects(
    keyFor(root, { isAsyncEncryptionAvailable: async () => false }),
    /Keychain/,
  );
  fs.writeFileSync(path.join(root, "history.sqlite"), "existing");
  await assert.rejects(
    keyFor(root, { isAsyncEncryptionAvailable: async () => true }),
    /Missing/,
  );
});
test("Unicode, phrase, literal FTS syntax, app, session, time and vector filters", (t) => {
  const v = memory(t);
  const id = v.add(record, picture);
  v.add(
    {
      ...record,
      app: "Preview",
      title: "Café",
      at: record.at - 10000,
      session: "two",
      vector: [1, 0],
    },
    picture,
  );
  assert.equal(v.find({ q: "cafe" }).length, 1);
  assert.equal(v.find({ q: "TextEdit" })[0].id, id);
  assert.equal(v.find({ q: '"plums ripe"' }).length, 0);
  assert.equal(v.find({ q: '" OR * : NOT ' }).length, 0);
  assert.equal(
    v.find({
      q: "ripe",
      from: record.at,
      app: "TextEdit",
      session: record.session,
    }).length,
    1,
  );
  assert.equal(v.find({ to: record.at - 1 }).length, 1);
  assert.equal(v.find({ q: "fruit", mode: "semantic" }, [0, 1])[0].id, id);
});
test("deletion removes bookmarks, full text, pixels and vectors across restarts", (t) => {
  const file = path.join(temp(t), "history.sqlite"),
    key = randomBytes(32);
  const v = new Vault(file, Buffer.from(key));
  const id = v.add({ ...record, star: true }, picture);
  v.remove([id]);
  assert.equal(v.find({ star: true }).length, 0);
  assert.equal(v.find({ q: "ripe" }).length, 0);
  assert.equal(v.db.prepare("SELECT count(*) AS n FROM ram.search").get().n, 0);
  assert.equal(v.detail(id), null);
  assert.equal(v.bytes, 0);
  v.close();
  const reopened = new Vault(file, key);
  assert.equal(reopened.find({}, [0, 1]).length, 0);
  reopened.close();
});
test("retention prunes old bookmarks and storage cap drops oldest", (t) => {
  const v = memory(t);
  v.add({ ...record, star: true, at: record.at - 31 * 86400000 }, picture);
  const id = v.add(record, picture);
  assert.equal(v.purge(), 1);
  assert.equal(v.find()[0].id, id);
  v.config.gigabytes = 0;
  assert.equal(v.purge(), 1);
  assert.equal(v.items.size, 0);
  for (const seconds of [0, Infinity, NaN, 1.5, 301])
    assert.throws(() => settings({ ...defaults, seconds }));
});
const displays = [
  { id: 11, main: true, width: 1920, height: 1080 },
  { id: 22, main: false, width: 1440, height: 2560 },
];
test("OCR exclusions are explicit and idle and heat suspend capture", () => {
  assert(!excluded("Login / browser"));
  assert(excluded("PRIvate project", "notes, private"));
  assert(!canSample(false, 0, "nominal"));
  assert(!canSample(true, 120, "nominal"));
  assert(!canSample(true, 3, "serious"));
  assert(canSample(true, 3, "nominal"));
});
function setup(t, capture, embed = async () => record.vector) {
  const jobs = { capture, embed, cancel: () => {} };
  const power = {
    getSystemIdleTime: () => 0,
    getCurrentThermalState: () => "nominal",
    isOnBatteryPower: () => false,
  };
  const rec = new Recorder(memory(t), jobs, power, () => {});
  t.after(() => rec.pause(true));
  return rec;
}
async function recorder(t, capture, embed) {
  const rec = setup(
    t,
    (mode, req) => (mode === "capture" ? capture(req) : displays),
    embed,
  );
  const { token } = await rec.list();
  assert(await rec.start(token));
  clearTimeout(rec.timer);
  return rec;
}
const frame = {
  id: "11",
  text: record.text,
  image: picture.toString("base64"),
  hash: "first",
};
const other = {
  ...frame,
  id: "22",
  text: "Ocean charts",
  hash: "second",
  image: Buffer.from("sea").toString("base64"),
};
const frames = [frame, other];
test("listing displays never records and stale or missing consent fails", async (t) => {
  const calls = [];
  const rec = setup(t, (mode) => {
    calls.push(mode);
    return displays;
  });
  assert(!rec.active);
  assert(!(await rec.start("bad")));
  const { token, displays: list } = await rec.list();
  assert.equal(list.length, 2);
  assert(!rec.active);
  assert(!(await rec.start("bad")));
  rec.clearChoices();
  assert(!(await rec.start(token)));
  assert.deepEqual(calls, ["list"]);
  assert.equal(rec.vault.items.size, 0);
});
test("missing permission, changed set and cancellation during authorization fail closed", async (t) => {
  const rec = setup(t, (mode) => (mode === "list" ? displays : [displays[0]]));
  assert(!(await rec.start((await rec.list()).token)));
  assert(!rec.active);
  let done;
  rec.jobs.capture = (mode) =>
    mode === "list" ? displays : new Promise((resolve) => (done = resolve));
  const started = rec.start((await rec.list()).token);
  rec.clearChoices();
  done(displays);
  assert(!(await started));
  rec.jobs.capture = (mode) => {
    if (mode === "list") return displays;
    throw Error("Denied");
  };
  await assert.rejects(rec.start((await rec.list()).token));
  assert(!rec.active);
});
test("denied screen access keeps history and requires fresh confirmation after a grant", async (t) => {
  let granted = false;
  const calls = [];
  const rec = setup(t, (mode) => {
    calls.push(mode);
    if (mode === "authorize" && !granted)
      throw Object.assign(Error("Access denied"), { code: 3 });
    return mode === "capture" ? frames : displays;
  });
  const old = rec.vault.add(record, picture);
  const { token } = await rec.list();
  await assert.rejects(rec.start(token), { code: 3 });
  assert.equal(rec.pending, null);
  assert.equal(rec.active, false);
  assert.equal(rec.vault.items.size, 1);
  granted = true;
  assert.equal(await rec.start(token), false);
  assert.deepEqual(calls, ["list", "authorize"]);
  assert(await rec.start((await rec.list()).token));
  clearTimeout(rec.timer);
  await rec.tick(rec.epoch);
  rec.pause(true);
  assert.equal(rec.vault.items.size, 3);
  assert.equal(rec.vault.detail(old).image, picture.toString("base64"));
});
test("both screens have searchable pixels at the same time and session, with per-display hashes", async (t) => {
  let call = 0;
  const rec = await recorder(t, (req) => {
    assert.deepEqual(
      req.sources.map((d) => d.id),
      [11, 22],
    );
    if (!call++) return frames;
    assert.deepEqual(req.previous, { 11: "first", 22: "second" });
    return [
      { id: "11", skip: "unchanged" },
      { ...other, text: "Reef survey" },
    ];
  });
  await rec.tick(rec.epoch);
  clearTimeout(rec.timer);
  const [a, b] = rec.vault.find();
  assert.equal(a.at, b.at);
  assert.equal(a.session, b.session);
  assert.equal(a.app, "Display 1");
  assert.equal(b.app, "Display 2");
  assert.equal(rec.vault.detail(b.id).image, other.image);
  assert.equal(rec.vault.find({ q: "ocean" })[0].id, b.id);
  await rec.tick(rec.epoch);
  assert.equal(rec.vault.items.size, 3);
  assert.equal(rec.vault.find({ app: "Display 2" }).length, 2);
});
test("explicit exclusion skips only the matching display", async (t) => {
  const rec = await recorder(t, () => frames);
  rec.vault.config.exclude = "plums";
  await rec.tick(rec.epoch);
  assert.deepEqual(
    rec.vault.find().map((r) => r.app),
    ["Display 2"],
  );
});
test("duplicate, missing or unknown screen responses stop the session without writes", async (t) => {
  for (const result of [
    [frame],
    [frame, frame],
    [frame, { ...other, id: "66" }],
  ]) {
    const rec = await recorder(t, () => result);
    await rec.tick(rec.epoch);
    assert(!rec.active);
    assert(!rec.sources.length);
    assert.equal(rec.vault.items.size, 0);
  }
});
test("failed multi-screen batch rolls back both indexes and byte totals", (t) => {
  const v = memory(t);
  assert.throws(() =>
    v.addBatch([
      { data: record, picture },
      { data: record, picture: null },
    ]),
  );
  assert.equal(v.db.prepare("select count(*) n from moments").get().n, 0);
  assert.equal(v.db.prepare("select count(*) n from ram.search").get().n, 0);
  assert.equal(v.items.size, 0);
  assert.equal(v.bytes, 0);
});
test("pause during asynchronous capture discards late output", async (t) => {
  let done;
  const rec = await recorder(t, () => new Promise((r) => (done = r)));
  const work = rec.tick(rec.epoch);
  rec.pause();
  done(frames);
  await work;
  assert.equal(rec.vault.items.size, 0);
  rec.resume();
  assert(rec.active);
  rec.pause(true);
  rec.resume();
  assert(!rec.active);
});
test("stop while embedding second display prevents both commits", async (t) => {
  let done,
    n = 0;
  const rec = await recorder(
    t,
    () => frames,
    () => (n++ ? new Promise((r) => (done = r)) : record.vector),
  );
  const work = rec.tick(rec.epoch);
  await new Promise(setImmediate);
  rec.pause(true);
  done(record.vector);
  await work;
  assert.equal(rec.vault.items.size, 0);
});
test("revoked permission or unplugged display ends approval", async (t) => {
  for (const code of [3, 6]) {
    const rec = await recorder(t, () => {
      throw Object.assign(Error(), { code });
    });
    await rec.tick(rec.epoch);
    assert(!rec.active);
    assert.equal(rec.sources.length, 0);
  }
});
test("failed embedding leaves keyword search available", async (t) => {
  const rec = await recorder(
    t,
    () => frames,
    () => {
      throw Error();
    },
  );
  await rec.tick(rec.epoch);
  assert.equal(rec.vault.find({ q: "ripe" }).length, 1);
});
test("natural-language time windows and bounded summary evidence", () => {
  const now = new Date(2026, 11, 16, 16);
  const yesterday = interpret(
    "What did I work on yesterday afternoon?",
    {},
    now,
  );
  assert.equal(yesterday.q, "");
  assert.equal(yesterday.from, +new Date(2026, 11, 15, 12));
  assert.equal(yesterday.to, +new Date(2026, 11, 15, 17) - 1);
  const tue = interpret(
    "Find the error last Tuesday between 2 pm and 4 pm",
    {},
    now,
  );
  assert.equal(tue.from, +new Date(2026, 11, 15, 14));
  assert.equal(tue.to, +new Date(2026, 11, 15, 16) - 1);
  assert.equal(tue.q, "error");
  assert.deepEqual(sample([7, 6, 5, 4, 3, 2, 1, 0], true), [0, 2, 3, 5, 7]);
});
test("no evidence avoids generation and unsupported citations", async (t) => {
  const r = await answer(
    memory(t),
    { embed: async () => [0, 1] },
    "Find apples",
  );
  assert.equal(r.refs.length, 0);
  assert.match(r.text, /enough matching evidence/);
});
test("unsupported citations and numbers return evidence without fabricated details", async (t) => {
  const v = memory(t);
  v.add(record, picture);
  for (const reply of ["Plums [99]", "Plums in 987654"]) {
    const result = await answer(
      v,
      { embed: async () => [0, 1], infer: async () => reply },
      "Find plums",
    );
    assert.match(result.text, /couldn’t verify/);
    assert.equal(result.refs[0].excerpt, record.text);
  }
});
test("deleting a row and reusing an internal SQLite id does not revive old hits", (t) => {
  const v = memory(t);
  const id = v.add(record, picture);
  v.remove([id]);
  v.add({ ...record, text: "Yellow cherries" }, picture);
  assert.equal(v.find({ q: "purple" }).length, 0);
  assert.equal(v.find({ q: "yellow" }).length, 1);
});
