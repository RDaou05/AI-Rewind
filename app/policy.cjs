// Restrict approval to document editors and viewers. Browser titles do not
// reliably expose private mode, URLs, authentication or embedded frames.
const editors = new Set([
  "com.apple.TextEdit",
  "com.apple.Preview",
  "com.apple.iWork.Pages",
  "com.apple.iWork.Numbers",
  "com.apple.iWork.Keynote",
  "com.apple.dt.Xcode",
  "com.microsoft.VSCode",
  "com.microsoft.Word",
  "com.microsoft.Excel",
  "com.microsoft.Powerpoint",
  "com.sublimetext.4",
  "com.barebones.bbedit",
  "com.typora.typora",
  "com.apple.freeform",
  "md.obsidian",
]);
function sensitive(input, exclude = "") {
  const content = input.normalize("NFKC").toLowerCase();
  if (
    /\b(passwords?|passcodes?|passkeys?|keychain|1password|bitwarden|private browsing|incognito|bank(ing)?|account number|credit card|debit card|routing number|tax return|payroll|confidential|sensitive|secret|sign[ -]?in|log[ -]?in|verification code|two.factor|authentication|recovery phrase|private key|api[ _-]?key|\.env)\b/i.test(
      content,
    ) ||
    /(?:\d[ -]?){13,19}\b|BEGIN [A-Z ]*PRIVATE KEY|\b(?:ghp_|github_pat_|sk-)[a-zA-Z0-9_-]{12,}/.test(
      input,
    )
  )
    return true;
  return exclude
    .normalize("NFKC")
    .toLowerCase()
    .split(/[,\n]/)
    .some((w) => w.trim() && content.includes(w.trim()));
}
function eligible(source, exclude) {
  return (
    !!source &&
    editors.has(source.bundle) &&
    !!source.title.trim() &&
    !sensitive([source.bundle, source.app, source.title].join("\n"), exclude) &&
    !/(^|\W)\.env(\W|$)/i.test(source.title)
  );
}
function canSample(active, idle, thermal) {
  return active && idle < 120 && !["serious", "critical"].includes(thermal);
}
module.exports = { sensitive, eligible, canSample };
