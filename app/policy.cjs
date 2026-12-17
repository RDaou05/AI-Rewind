// Full-display mode honors explicit exclusions independently on each display.
// OCR is best-effort. It cannot establish that a screen is safe to record.
function excluded(text, exclude = "") {
  const content = text.normalize("NFKC").toLowerCase();
  return exclude
    .normalize("NFKC")
    .toLowerCase()
    .split(/[,\n]/)
    .some((w) => w.trim() && content.includes(w.trim()));
}
function canSample(active, idle, thermal) {
  return active && idle < 120 && !["serious", "critical"].includes(thermal);
}
module.exports = { excluded, canSample };
