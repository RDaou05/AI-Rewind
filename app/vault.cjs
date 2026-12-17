const { DatabaseSync } = require("node:sqlite");
const {
  randomBytes,
  randomUUID,
  createCipheriv,
  createDecipheriv,
} = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

async function keyFor(dir, safe) {
  if (!(await safe.isAsyncEncryptionAvailable()))
    throw Error("Keychain unavailable");
  const file = path.join(dir, "key.vault");
  if (!fs.existsSync(file)) {
    if (fs.existsSync(path.join(dir, "history.sqlite")))
      throw Error("Missing key");
    const key = randomBytes(32);
    const wrapped = await safe.encryptStringAsync(key.toString("base64"));
    fs.writeFileSync(file, wrapped, { mode: 0o600, flag: "wx", flush: true });
    return key;
  }
  const plain = await safe.decryptStringAsync(fs.readFileSync(file));
  const key = Buffer.from(plain.result, "base64");
  if (key.length !== 32) throw Error("Invalid key");
  return key;
}

function seal(key, label, data) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(label));
  return Buffer.concat([
    iv,
    cipher.update(data),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}
function open(key, label, blob) {
  const decipher = createDecipheriv("aes-256-gcm", key, blob.subarray(0, 12));
  decipher.setAAD(Buffer.from(label));
  decipher.setAuthTag(blob.subarray(-16));
  return Buffer.concat([
    decipher.update(blob.subarray(12, -16)),
    decipher.final(),
  ]);
}

const defaults = {
  seconds: 10,
  quality: 0.72,
  days: 30,
  gigabytes: 5,
  battery: true,
  threads: 3,
  exclude: "",
};
function settings(input) {
  const out = {};
  for (const [key, min, max] of [
    ["seconds", 5, 300],
    ["days", 1, 365],
    ["gigabytes", 1, 100],
    ["threads", 1, 4],
    ["quality", 0.4, 0.95],
  ]) {
    const n = input[key];
    if (
      !Number.isFinite(n) ||
      n < min ||
      n > max ||
      (key !== "quality" && !Number.isInteger(n))
    )
      throw Error("Invalid setting");
    out[key] = n;
  }
  return {
    ...out,
    battery: !!input.battery,
    exclude: String(input.exclude).slice(0, 1000),
  };
}
function terms(q) {
  return (q.slice(0, 400).match(/"[^"]+"|[\p{L}\p{N}]+/gu) || [])
    .map((s) => s.replaceAll('"', ""))
    .filter((s) => /[\p{L}\p{N}]/u.test(s))
    .slice(0, 24);
}
function dot(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

class Vault {
  constructor(file, key) {
    this.key = key;
    this.db = new DatabaseSync(file);
    this.db
      .exec(`PRAGMA auto_vacuum=FULL; PRAGMA temp_store=MEMORY; PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS moments(id TEXT PRIMARY KEY,info BLOB NOT NULL,picture BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY,body BLOB NOT NULL);
      ATTACH DATABASE ':memory:' AS ram;
      CREATE VIRTUAL TABLE ram.search USING fts5(app,title,body, content='', contentless_delete=1, tokenize='unicode61');`);
    this.items = new Map();
    this.bytes = 0;
    const cfg = this.db.prepare("SELECT body FROM config WHERE id=1").get();
    this.config = cfg
      ? settings(JSON.parse(open(key, "settings", cfg.body)))
      : { ...defaults };
    this.index = this.db.prepare(
      "INSERT INTO ram.search(rowid,app,title,body) VALUES(?,?,?,?)",
    );
    this.db.exec("BEGIN");
    for (const row of this.db
      .prepare(
        "SELECT rowid,id,info,length(picture) AS n FROM moments ORDER BY rowid",
      )
      .iterate()) {
      this.cache(
        row.id,
        row.rowid,
        JSON.parse(open(key, row.id, row.info)),
        row.n,
        row.info.length,
      );
    }
    this.db.exec("COMMIT");
    this.purge();
  }
  save(input) {
    const cfg = settings(input);
    this.db
      .prepare("INSERT OR REPLACE INTO config VALUES(1,?)")
      .run(seal(this.key, "settings", JSON.stringify(cfg)));
    this.config = cfg;
    return this.purge();
  }
  cache(id, num, record, imageBytes, infoBytes) {
    const size = imageBytes + infoBytes;
    const { text, vector, ...meta } = record;
    this.index.run(num, meta.app, meta.title, text);
    this.items.set(id, {
      id,
      num,
      infoBytes,
      ...meta,
      vector: vector ? Float32Array.from(vector) : null,
      size,
    });
    this.bytes += size;
  }
  add(data, picture) {
    const id = randomUUID();
    const info = seal(this.key, id, JSON.stringify(data));
    const image = seal(this.key, id + "/image", picture);
    const { lastInsertRowid } = this.db
      .prepare("INSERT INTO moments VALUES(?,?,?)")
      .run(id, info, image);
    this.cache(id, lastInsertRowid, data, image.length, info.length);
    return id;
  }
  // Commit a sampling interval together, including the in-memory FTS index.
  addBatch(entries) {
    const ids = [];
    const bytes = this.bytes;
    this.db.exec("BEGIN");
    try {
      for (const { data, picture } of entries)
        ids.push(this.add(data, picture));
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      for (const id of ids) this.items.delete(id);
      this.bytes = bytes;
      throw error;
    }
    return ids;
  }
  record(id) {
    const row = this.db.prepare("SELECT info FROM moments WHERE id=?").get(id);
    if (row) return JSON.parse(open(this.key, id, row.info));
  }
  detail(id) {
    const data = this.record(id);
    if (!data) return null;
    const { picture } = this.db
      .prepare("SELECT picture FROM moments WHERE id=?")
      .get(id);
    delete data.vector;
    return {
      ...data,
      id,
      image: open(this.key, id + "/image", picture).toString("base64"),
    };
  }
  bookmark(id) {
    const data = this.record(id);
    if (!data) return;
    data.star = !data.star;
    const info = seal(this.key, id, JSON.stringify(data));
    this.db.prepare("UPDATE moments SET info=? WHERE id=?").run(info, id);
    const item = this.items.get(id);
    item.star = data.star;
    const delta = info.length - item.infoBytes;
    item.infoBytes = info.length;
    item.size += delta;
    this.bytes += delta;
  }
  remove(ids) {
    if (!ids.length) return 0;
    const disk = this.db.prepare("DELETE FROM moments WHERE id=?");
    const ram = this.db.prepare("DELETE FROM ram.search WHERE rowid=?");
    this.db.exec("BEGIN");
    try {
      for (const id of ids) {
        const item = this.items.get(id);
        if (!item) continue;
        disk.run(id);
        ram.run(item.num);
      }
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    for (const id of ids) {
      const item = this.items.get(id);
      if (item) this.bytes -= item.size;
      this.items.delete(id);
    }
    return ids.length;
  }
  purge(now = Date.now()) {
    const expired = now - this.config.days * 86400000;
    let bytes = this.bytes;
    const ids = [];
    for (const item of this.items.values()) {
      if (item.at < expired || bytes > this.config.gigabytes * 1e9) {
        ids.push(item.id);
        bytes -= item.size;
      }
    }
    return this.remove(ids);
  }
  find(
    { q = "", app, session, from, to, star, mode = "keyword" } = {},
    vector,
    any = false,
  ) {
    const words = terms(q);
    const scores = new Map();
    if (words.length && mode !== "semantic") {
      const query = words
        .map((w) => '"' + w + '"')
        .join(any ? " OR " : " AND ");
      for (const row of this.db
        .prepare(
          "SELECT rowid,bm25(search,3,3,1) score FROM ram.search WHERE search MATCH ?",
        )
        .iterate(query))
        scores.set(row.rowid, -row.score);
    }
    const rows = [];
    for (const item of this.items.values()) {
      if (
        (app && item.app !== app) ||
        (session && item.session !== session) ||
        (from && item.at < from) ||
        (to && item.at > to) ||
        (star && !item.star)
      )
        continue;
      const exact = scores.get(item.num);
      const similarity = dot(item.vector, vector);
      if (
        q &&
        exact === undefined &&
        !(vector && similarity >= (any ? 0.34 : 0.26))
      )
        continue;
      const { size, num, infoBytes, vector: _, ...meta } = item;
      rows.push({
        ...meta,
        score: (exact === undefined ? 0 : 1 + Math.log1p(exact)) + similarity,
      });
    }
    return rows.sort((a, b) => b.score - a.score || b.at - a.at);
  }
  close() {
    this.db.close();
    this.key.fill(0);
  }
}
module.exports = { Vault, defaults, settings, keyFor, terms, dot };
