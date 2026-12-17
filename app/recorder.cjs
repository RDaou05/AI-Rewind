const { randomUUID } = require("node:crypto");
const { excluded, canSample } = require("./policy.cjs");

function describe(display, i) {
  return {
    ...display,
    app: "Display " + (i + 1),
    title:
      (display.main ? "Main · " : "") + display.width + " × " + display.height,
  };
}
function sameDisplays(expected, actual) {
  return (
    Array.isArray(actual) &&
    expected.length > 0 &&
    expected.length === actual.length &&
    expected.every((d, i) =>
      ["id", "main", "width", "height"].every((k) => d[k] === actual[i][k]),
    )
  );
}

class Recorder {
  constructor(vault, jobs, power, notify) {
    Object.assign(this, { vault, jobs, power, notify });
    this.active = false;
    this.sources = [];
    this.epoch = 0;
    this.previous = {};
    this.status = "Recording off";
  }
  clearChoices() {
    this.pending = null;
    this.jobs.cancel("list");
    this.jobs.cancel("authorize");
  }
  async list() {
    if (this.sources.length) throw Error("Already recording");
    this.clearChoices();
    const token = randomUUID();
    this.pending = { token };
    const displays = await this.jobs.capture("list");
    if (
      this.pending?.token !== token ||
      !displays.length ||
      new Set(displays.map((d) => d.id)).size !== displays.length
    )
      throw Error("No display set");
    this.pending.displays = displays.map(describe);
    return {
      token,
      displays: this.pending.displays.map(({ app, title }) => ({ app, title })),
    };
  }
  async start(token) {
    const request = this.pending;
    if (
      !request?.displays ||
      request.token !== token ||
      request.starting ||
      this.sources.length ||
      this.active
    )
      return false;
    request.starting = true;
    let actual;
    try {
      actual = await this.jobs.capture("authorize");
    } catch (error) {
      // A later permission grant must never revive an unsuccessful request.
      if (this.pending === request) this.pending = null;
      throw error;
    }
    if (
      this.pending !== request ||
      this.sources.length ||
      !sameDisplays(request.displays, actual)
    )
      return false;
    this.pending = null;
    this.sources = request.displays;
    this.session = randomUUID();
    this.resume();
    return true;
  }
  resume() {
    if (this.active || !this.sources.length) return;
    this.active = true;
    const epoch = ++this.epoch;
    this.status = "Recording all displays";
    this.notify();
    this.timer = setTimeout(() => this.tick(epoch), 1200);
  }
  pause(end = false, message) {
    this.active = false;
    this.epoch++;
    clearTimeout(this.timer);
    this.jobs.cancel("capture");
    this.jobs.cancel("index");
    this.clearChoices();
    if (end) {
      this.sources = [];
      this.previous = {};
    }
    this.status = message || (this.sources.length ? "Paused" : "Recording off");
    this.notify();
  }
  ready() {
    return canSample(
      this.active,
      this.power.getSystemIdleTime(),
      this.power.getCurrentThermalState(),
    );
  }
  async tick(epoch) {
    if (epoch !== this.epoch || !this.active) return;
    const cfg = this.vault.config;
    let changed = false;
    try {
      if (!this.ready()) {
        this.status = "Waiting · idle or warm";
        return;
      }
      const at = Date.now();
      const frames = await this.jobs.capture("capture", {
        sources: this.sources,
        quality: cfg.quality,
        previous: this.previous,
      });
      if (epoch !== this.epoch || !this.ready()) return;
      if (
        !Array.isArray(frames) ||
        frames.length !== this.sources.length ||
        frames.some((f, i) => f.id !== String(this.sources[i].id))
      ) {
        this.pause(true, "Displays changed · start a new session");
        return;
      }
      const pending = [],
        hashes = {};
      let skipped = false;
      for (const [i, frame] of frames.entries()) {
        if (frame.skip === "unchanged") continue;
        const { app, title } = this.sources[i];
        if (excluded(frame.text, cfg.exclude)) {
          skipped = true;
          delete this.previous[frame.id];
          continue;
        }
        const text = frame.text.slice(0, 16000);
        let vector = null;
        try {
          vector = await this.jobs.embed([app, title, text].join(" "), "index");
        } catch {}
        if (epoch !== this.epoch || !this.ready()) return;
        pending.push({
          data: {
            app,
            title,
            at,
            text,
            vector,
            session: this.session,
            star: false,
          },
          picture: Buffer.from(frame.image, "base64"),
        });
        hashes[frame.id] = frame.hash;
      }
      if (pending.length) {
        this.vault.addBatch(pending);
        Object.assign(this.previous, hashes);
        changed = this.vault.purge() ? "purged" : "added";
      }
      this.status = skipped
        ? "Skipped an excluded screen"
        : !pending.length
          ? "Recording · no change"
          : pending.some((p) => !p.data.vector)
            ? "Recording · keyword only"
            : "Recording all displays";
    } catch (e) {
      if (epoch === this.epoch)
        this.pause(
          true,
          e.code === 3
            ? "Screen Recording access required"
            : e.code === 6
              ? "Displays changed · start a new session"
              : "Capture stopped · check access and storage",
        );
    } finally {
      if (epoch === this.epoch && this.active) {
        this.notify(changed);
        const factor = cfg.battery && this.power.isOnBatteryPower() ? 2 : 1;
        this.timer = setTimeout(
          () => this.tick(epoch),
          cfg.seconds * factor * 1000,
        );
      }
    }
  }
}
module.exports = { Recorder, sameDisplays };
