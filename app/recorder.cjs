const { randomUUID } = require("node:crypto");
const { eligible, sensitive, canSample } = require("./policy.cjs");

class Recorder {
  constructor(vault, jobs, power, notify) {
    Object.assign(this, { vault, jobs, power, notify });
    this.active = false;
    this.sources = [];
    this.choices = [];
    this.epoch = 0;
    this.previous = {};
    this.status = "Recording off";
  }
  async list() {
    const epoch = this.epoch;
    const results = await this.jobs.capture("list");
    if (epoch !== this.epoch || this.sources.length) return [];
    this.choices = results.filter((s) =>
      eligible(s, this.vault.config.exclude),
    );
    return this.choices.map(({ id, title, app }) => ({ id, title, app }));
  }
  start(ids) {
    const list = this.choices.filter(
      (s) => ids.includes(s.id) && eligible(s, this.vault.config.exclude),
    );
    if (
      !list.length ||
      list.length !== ids.length ||
      this.sources.length ||
      this.active
    )
      return false;
    this.choices = [];
    this.sources = list;
    this.session = randomUUID();
    this.resume();
    return true;
  }
  resume() {
    if (this.active || !this.sources.length) return;
    this.active = true;
    this.epoch++;
    this.status = "Waiting for approved window";
    this.notify();
    this.timer = setTimeout(() => this.tick(this.epoch), 1200);
  }
  pause(end = false, message) {
    this.active = false;
    this.epoch++;
    clearTimeout(this.timer);
    this.jobs.cancel("capture");
    this.jobs.cancel("index");
    if (end) {
      this.jobs.cancel("list");
      this.sources = [];
      this.previous = {};
      this.choices = [];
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
      const frame = await this.jobs.capture("capture", {
        sources: this.sources,
        quality: cfg.quality,
        previous: this.previous,
      });
      if (epoch !== this.epoch || !this.ready()) return;
      if (frame.skip) {
        this.status =
          frame.skip === "focus"
            ? "Waiting for approved window"
            : "Recording · no change";
        return;
      }
      const source = this.sources.find((s) => String(s.id) === frame.id);
      if (
        !eligible(source, cfg.exclude) ||
        sensitive(frame.text, cfg.exclude)
      ) {
        this.status = "Skipped sensitive content";
        return;
      }
      const { app, title } = source;
      const text = frame.text.slice(0, 16000);
      let vector = null;
      try {
        vector = await this.jobs.embed([app, title, text].join(" "), "index");
      } catch {}
      if (epoch !== this.epoch || !this.ready()) return;
      this.vault.add(
        { app, title, at, text, vector, session: this.session, star: false },
        Buffer.from(frame.image, "base64"),
      );
      this.previous[frame.id] = frame.hash;
      const expired = this.vault.purge();
      changed = expired ? "purged" : "added";
      this.status = vector ? "Recording" : "Recording · keyword only";
    } catch (e) {
      if (epoch === this.epoch)
        this.pause(
          true,
          e.code === 3
            ? "Screen Recording access required"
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
module.exports = { Recorder };
