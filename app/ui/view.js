const api = window.rewind;
const $ = (id) => document.getElementById(id);
const icon = (name) => icons[name] || "";
const safe = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const time = (at) =>
  new Date(at).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
const day = (at) =>
  new Date(at).toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const stamp = (at) => day(at) + " · " + time(at);
const size = (n) =>
  n >= 1e9 ? (n / 1e9).toFixed(2) + " GB" : (n / 1e6).toFixed(1) + " MB";
const range = (a, b) => ({
  from: Date.parse($(a).value) || null,
  to: Date.parse($(b).value) + 59999 || null,
});
let section = "timeline",
  state,
  items = [],
  selected,
  drawn = 0,
  searchEpoch = 0,
  detailEpoch = 0,
  askEpoch = 0,
  busy = false,
  toastTimer,
  debounce;
document
  .querySelectorAll("[data-icon]")
  .forEach((i) => (i.outerHTML = icon(i.dataset.icon)));
function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 4500);
}
window.addEventListener("unhandledrejection", (e) => {
  e.preventDefault();
  toast("Couldn’t complete that action. Please try again.");
});
function controls(s) {
  state = s;
  $("storage").textContent =
    size(s.bytes) + " of " + s.config.gigabytes + " GB";
  $("meter").value = s.bytes / (s.config.gigabytes * 1e9);
  const title = [s.status, ...s.approved].join("\n");
  $("sessionInfo").hidden = !s.approved.length;
  $("sessionInfo").innerHTML =
    "<strong>" +
    safe(s.status) +
    "</strong>" +
    s.approved
      .map(
        (title) =>
          '<span class="clip" title="' +
          safe(title) +
          '">' +
          safe(title) +
          "</span>",
      )
      .join("") +
    "<small>⌘ ⇧ F8 · End session</small>";
  const status = s.active
    ? "Recording"
    : s.approved.length
      ? "Paused"
      : "Recording off";
  $("controls").innerHTML =
    '<span class="status ' +
    (s.active ? "live" : "") +
    '" title="' +
    safe(title) +
    '">' +
    status +
    "</span>" +
    (s.approved.length
      ? '<button class="border" id="toggle">' +
        (s.active ? icon("pause") + "Pause" : icon("play") + "Resume") +
        '</button><button class="icon red" id="stop" title="End session (⌘ ⇧ F8)" aria-label="End session">' +
        icon("square") +
        "Stop</button>"
      : '<button class="border" id="choose">' +
        icon("plus") +
        "New session</button>");
  if ($("choose")) $("choose").onclick = picker;
  if ($("toggle"))
    $("toggle").onclick = () => (s.active ? api.pause() : api.resume());
  if ($("stop")) $("stop").onclick = () => api.stop();
}
function clearDetail() {
  detailEpoch++;
  $("detail").replaceChildren();
  $("zoom").close();
  $("zoom").querySelector("img").removeAttribute("src");
}
function resetFilters() {
  for (const id of ["from", "to", "apps", "sessions", "search"])
    $(id).value = "";
  $("mode").value = "keyword";
  $("filters").hidden = true;
  $("filtersButton").setAttribute("aria-expanded", "false");
}
function navigate(name) {
  if (name === "record") return picker();
  if (name === "search") {
    navigate("timeline");
    $("search").focus();
    return;
  }
  section = name;
  for (const btn of document.querySelectorAll("[data-nav]"))
    btn.classList.toggle("current", btn.dataset.nav === name);
  $("history").hidden = !["timeline", "bookmarks"].includes(name);
  $("settings").hidden = name !== "settings";
  $("ask").hidden = name !== "ask";
  if (name === "settings") {
    for (const [k, v] of Object.entries(state.config)) {
      const input = $("preferences").elements[k];
      if (k === "battery") input.checked = v;
      else input.value = v;
    }
  }
  if (name === "ask") $("question").focus();
  if (!$("history").hidden) {
    $("heading").textContent = name === "bookmarks" ? "Bookmarks" : "Timeline";
    refresh();
  }
}
document
  .querySelectorAll("[data-nav]")
  .forEach((btn) => (btn.onclick = () => navigate(btn.dataset.nav)));
async function picker() {
  if (state.approved.length || $("picker").open) return;
  if (!state.shortcut)
    return toast(
      "Stop shortcut ⌘ ⇧ F8 is in use. Free it and restart AI Rewind.",
    );
  $("start").disabled = true;
  $("choices").textContent = "Checking connected displays…";
  $("exclusions").hidden = !state.config.exclude.trim();
  $("interval").textContent = state.config.seconds;
  $("picker").showModal();
  try {
    const { token, displays } = await api.displays();
    if (!$("picker").open) return;
    $("choices").innerHTML = displays
      .map(
        (d) =>
          '<div class="screen">' +
          icon("monitor") +
          "<b>" +
          safe(d.app) +
          "</b><span>" +
          safe(d.title) +
          "</span></div>",
      )
      .join("");
    $("start").textContent =
      displays.length === 1
        ? "Start recording"
        : "Record all " + displays.length + " displays";
    $("start").disabled = false;
    $("start").onclick = async () => {
      $("start").disabled = true;
      $("start").textContent = "Starting…";
      try {
        controls(await api.start(token));
        $("picker").close();
        resetFilters();
        navigate("timeline");
      } catch (error) {
        $("start").textContent = "Unable to start";
        $("choices").textContent = error.message.includes(
          "Screen & System Audio",
        )
          ? "Recording is off. In System Settings → Privacy & Security → Screen & System Audio Recording, allow this copy of AI Rewind. If an older copy is already enabled, remove its entry and add this app with +. Quit with ⌘Q, reopen the same copy and start a new session."
          : "Could not start. Close this panel and check the connected displays again.";
      }
    };
  } catch {
    $("choices").textContent =
      "Could not find available displays. Close this panel and try again.";
  }
}
$("close").onclick = () => $("picker").close();
$("picker").onclose = () => {
  $("choices").replaceChildren();
  $("start").onclick = null;
  $("start").textContent = "Start recording";
  api.clearChoices();
};
function options(id, rows, label) {
  const select = $(id),
    v = select.value;
  select.replaceChildren(
    new Option(label, ""),
    ...rows.map(([value, text]) => new Option(text, value)),
  );
  select.value = v;
  if (select.selectedIndex === -1) select.selectedIndex = 0;
}
function filters() {
  return {
    q: $("search").value.trim(),
    mode: $("mode").value,
    star: section === "bookmarks",
    app: $("apps").value,
    session: $("sessions").value,
    ...range("from", "to"),
  };
}
function empty() {
  const el = $("empty");
  const active = state.approved.length;
  if (!state.count && section === "timeline") {
    el.innerHTML =
      '<img src="first.svg" alt=""><h2>' +
      (active
        ? state.active
          ? "Recording all displays"
          : "Session paused"
        : "Start your timeline") +
      "</h2><p>" +
      (active
        ? state.active
          ? "Snapshots will appear here as your screens change."
          : "Resume when you’re ready to capture all screens again."
        : "Save searchable snapshots of every connected display while you work.") +
      "</p>" +
      (active
        ? '<button class="border" id="begin">' +
          (state.active ? icon("pause") + "Pause" : icon("play") + "Resume") +
          "</button>"
        : '<button class="primary" id="begin">' +
          icon("monitor") +
          "Record all displays…</button>") +
      "<small>" +
      icon("lock-keyhole") +
      "Encrypted and stored on this Mac</small>";
    $("begin").onclick = active
      ? () => (state.active ? api.pause() : api.resume())
      : picker;
  } else {
    const bookmarks = section === "bookmarks" && !filters().q;
    el.innerHTML =
      icon(bookmarks ? "bookmark" : "search") +
      "<h2>" +
      (bookmarks ? "No bookmarks here" : "No matching moments") +
      "</h2><p>" +
      (bookmarks
        ? "Bookmark a moment in your timeline to find it here."
        : "Try a shorter phrase, semantic search or a wider date range.") +
      '</p><button class="border" id="clear">Show timeline</button>';
    $("clear").onclick = () => {
      resetFilters();
      navigate("timeline");
    };
  }
}
let reportedReady = false;
async function refresh(target, keep = false) {
  const epoch = ++searchEpoch;
  const f = filters();
  let result;
  try {
    result = await api.search(f);
  } catch {
    if (epoch === searchEpoch) toast("Search unavailable. Try keyword search.");
    return;
  }
  if (epoch !== searchEpoch) return;
  items = result.list;
  if (!reportedReady) {
    reportedReady = true;
    requestAnimationFrame(() => api.ready());
  }
  options(
    "apps",
    result.apps.map((a) => [a, a]),
    "All sources",
  );
  options(
    "sessions",
    result.sessions.map(([id, at]) => [id, stamp(at)]),
    "All sessions",
  );
  $("filtersButton").classList.toggle(
    "active",
    !!(f.app || f.session || f.from || f.to),
  );
  $("tools").hidden = !state.count;
  $("count").textContent = items.length
    ? items.length.toLocaleString() +
      " moment" +
      (items.length === 1 ? "" : "s")
    : "";
  $("results").hidden = !items.length;
  $("empty").hidden = !!items.length;
  const rail = $("list").parentElement,
    oldScroll = rail.scrollTop;
  $("list").replaceChildren();
  drawn = 0;
  if (!items.length) {
    clearDetail();
    selected = null;
    empty();
    return;
  }
  $("empty").replaceChildren();
  const index = Math.max(
    0,
    items.findIndex((r) => r.id === (target || (keep ? selected : null))),
  );
  appendRows(Math.max(80, index + 10));
  if (keep) rail.scrollTop = oldScroll;
  else rail.scrollTop = 0;
  if (keep && selected === items[index].id && $("scrub")) {
    $("older").disabled = index === items.length - 1;
    $("scrub").max = items.length - 1;
    $("scrub").value = items.length - 1 - index;
    $("newer").disabled = index === 0;
    $("position").textContent = items.length - index + " / " + items.length;
    mark(index, false);
  } else select(index);
}
function appendRows(n = 80) {
  let html = "";
  const end = Math.min(drawn + n, items.length);
  while (drawn < end) {
    const r = items[drawn];
    if (!drawn || day(r.at) !== day(items[drawn - 1].at))
      html += "<h3>" + day(r.at) + "</h3>";
    html +=
      '<button class="moment" id="r' +
      drawn +
      '" data-index="' +
      drawn +
      '"><small>' +
      time(r.at) +
      (r.star ? icon("bookmark") : "") +
      "</small><b>" +
      safe(r.app) +
      "</b><span>" +
      safe(r.title) +
      "</span></button>";
    drawn++;
  }
  $("list").insertAdjacentHTML("beforeend", html);
}
$("list").parentElement.onscroll = (e) => {
  const el = e.target;
  if (el.scrollHeight - el.scrollTop - el.clientHeight < 350) appendRows();
};
$("list").onclick = (e) => {
  const row = e.target.closest("[data-index]");
  if (row) select(Number(row.dataset.index));
};
function mark(i, scroll = true) {
  $("list").querySelector(".active")?.classList.remove("active");
  const row = $("r" + i);
  row.classList.add("active");
  if (scroll) row.scrollIntoView({ block: "nearest" });
}
async function select(i) {
  if (!items[i]) return;
  selected = items[i].id;
  if (i >= drawn) appendRows(i - drawn + 40);
  mark(i);
  const epoch = ++detailEpoch;
  const record = await api.detail(selected);
  if (!record || epoch !== detailEpoch) return;
  const { app, title, text, at, image, star, id } = record;
  const detail = $("detail");
  const focusScrub = document.activeElement === $("scrub");
  if (!$("scrub")) {
    detail.innerHTML =
      '<div class="row"><div><h3 id="recordTitle" class="clip"></h3><small id="recordTime"></small></div><button class="icon" id="star" aria-label="Bookmark" title="Bookmark">' +
      icon("bookmark") +
      '</button><button class="icon red" id="remove" aria-label="Delete moment" title="Delete moment">' +
      icon("trash-2") +
      "</button></div>" +
      '<div class="viewer"><img id="shot" alt="Saved screenshot" tabindex="0" role="button"><pre id="ocr" hidden></pre></div>' +
      '<div class="row"><button class="icon" id="older" aria-label="Previous moment">' +
      icon("chevron-left") +
      '</button><input type="range" id="scrub" min="0" aria-label="Scrub moments"><button class="icon" id="newer" aria-label="Next moment">' +
      icon("chevron-right") +
      '</button><small id="position"></small></div>' +
      '<div class="row"><button class="border" id="text"></button><button class="red" id="removeSession">Delete session…</button></div>';
    $("text").onclick = () => {
      $("ocr").hidden = !$("ocr").hidden;
      viewMode();
    };
    $("shot").onclick = () => {
      $("zoom").querySelector("img").src = $("shot").src;
      $("zoom").showModal();
    };
    $("shot").onkeydown = (e) => {
      if (e.key === "Enter") $("shot").click();
    };
    $("scrub").oninput = (e) =>
      select(items.length - 1 - Number(e.target.value));
  }
  function viewMode() {
    $("shot").hidden = !$("ocr").hidden;
    $("text").innerHTML = $("ocr").hidden
      ? icon("scan-text") + "Extracted text"
      : icon("image") + "Screenshot";
  }
  viewMode();
  $("recordTitle").textContent = title;
  $("recordTitle").title = title;
  $("recordTime").textContent = app + " · " + stamp(at);
  $("shot").src = "data:image/jpeg;base64," + image;
  $("ocr").textContent = text || "No readable text in this moment.";
  $("ocr").scrollTop = 0;
  $("star").classList.toggle("active", star);
  $("star").setAttribute("aria-pressed", star);
  $("star").onclick = () => api.bookmark(id);
  $("remove").onclick = () => remove({ scope: "moment", id });
  $("removeSession").onclick = () => remove({ scope: "session", id });
  $("scrub").max = items.length - 1;
  $("scrub").value = items.length - 1 - i;
  if (focusScrub) $("scrub").focus();
  $("older").disabled = i === items.length - 1;
  $("newer").disabled = i === 0;
  $("older").onclick = () =>
    select(items.findIndex((r) => r.id === selected) + 1);
  $("newer").onclick = () =>
    select(items.findIndex((r) => r.id === selected) - 1);
  $("position").textContent = items.length - i + " / " + items.length;
}
$("unzoom").onclick = () => $("zoom").close();
$("zoom").onclose = () => $("zoom").querySelector("img").removeAttribute("src");
$("search").oninput = () => {
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    if ($("history").hidden) navigate("timeline");
    else refresh();
  }, 230);
};
$("filtersButton").onclick = () => {
  $("filters").hidden = !$("filters").hidden;
  $("filtersButton").setAttribute("aria-expanded", !$("filters").hidden);
};
for (const id of ["apps", "sessions", "from", "to", "mode"])
  $(id).onchange = () => refresh();
$("reset").onclick = () => {
  resetFilters();
  refresh();
};
window.onkeydown = (e) => {
  if (document.querySelector("dialog[open]")) return;
  if (e.metaKey && e.key === "k") {
    e.preventDefault();
    navigate("search");
    $("search").select();
    return;
  }
  if (
    ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) ||
    $("history").hidden ||
    !items.length
  )
    return;
  if (e.key === "ArrowLeft") $("older")?.click();
  if (e.key === "ArrowRight") $("newer")?.click();
};
async function remove(value) {
  const result = await api.delete(value);
  if (result === "empty") toast("No moments in that selection.");
  else if (result) toast("Deleted from this Mac.");
}
$("deleteAll").onclick = () => remove({ scope: "all" });
$("deletePeriod").onclick = () => {
  const dates = range("deleteFrom", "deleteTo");
  if (!dates.from || !dates.to || dates.from > dates.to)
    return toast("Select a valid start and end time.");
  remove({ scope: "period", ...dates });
};
$("preferences").onsubmit = async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  for (const k of ["quality", "seconds", "gigabytes", "threads", "days"])
    data[k] = Number(data[k]);
  if (await api.settings(data)) toast("Settings saved.");
};
function intro() {
  askEpoch++;
  busy = false;
  $("send").setAttribute("aria-label", "Ask Rewind");
  $("send").innerHTML = icon("arrow-up");
  $("conversation").innerHTML =
    '<div id="intro">' +
    icon("sparkles") +
    "<h2>What would you like to recall?</h2><p>Search across your saved moments in plain language. Your question stays on this Mac.</p></div>";
  for (const example of [
    "What did I work on today?",
    "Which app was I using most recently?",
    "Summarize my activity this afternoon",
  ]) {
    const btn = document.createElement("button");
    btn.className = "border";
    btn.textContent = example;
    btn.onclick = () => {
      $("question").value = example;
      $("question").focus();
    };
    $("intro").append(btn);
  }
}
$("question").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $("questionBox").requestSubmit();
  }
};
$("questionBox").onsubmit = async (e) => {
  e.preventDefault();
  if (busy) {
    intro();
    await api.cancel();
    return;
  }
  const q = $("question").value.trim();
  if (!q) return;
  $("question").value = "";
  const epoch = ++askEpoch;
  busy = true;
  $("send").setAttribute("aria-label", "Cancel answer");
  $("send").innerHTML = icon("square");
  const pane = $("conversation");
  pane.innerHTML =
    '<div class="question">' +
    safe(q) +
    "</div><strong>" +
    icon("sparkles") +
    'Rewind</strong><div class="answer" role="status">Searching locally…</div>';
  try {
    const { text, refs } = await api.ask({ q });
    if (epoch !== askEpoch) return;
    pane.querySelector(".answer").textContent = text;
    refs.forEach((r, i) => {
      const button = document.createElement("button");
      button.className = "ref";
      button.innerHTML =
        '<span class="clip"><small>[' +
        (i + 1) +
        "] " +
        stamp(r.at) +
        '</small><span class="clip">' +
        safe(r.app + " · " + r.title) +
        '</span><span class="clip excerpt">' +
        safe(r.excerpt) +
        "</span></span>" +
        icon("arrow-right");
      button.title = r.excerpt;
      button.onclick = () => {
        resetFilters();
        navigate("timeline");
        refresh(r.id);
      };
      pane.append(button);
    });
  } catch {
    if (epoch === askEpoch)
      pane.querySelector(".answer").textContent =
        "The local model could not finish. Try a shorter question or use keyword search.";
  } finally {
    if (epoch === askEpoch) {
      busy = false;
      $("send").setAttribute("aria-label", "Ask Rewind");
      $("send").innerHTML = icon("arrow-up");
    }
  }
};
api.onUpdate((s, change) => {
  if (!state) return;
  const old = state;
  if (s.status.startsWith("Displays changed") && $("picker").open) {
    $("picker").close();
    toast(s.status);
  }
  controls(s);
  if (change === "purged") {
    clearDetail();
    intro();
    items = [];
    $("list").replaceChildren();
    $("apps").replaceChildren();
    $("sessions").replaceChildren();
    resetFilters();
  }
  if (change)
    refresh(
      change === "bookmark" ? selected : null,
      change === "added" && old.count > 0 && selected !== items[0]?.id,
    );
  else if (!items.length) empty();
  if (old.active && !s.active && s.status !== "Paused") toast(s.status);
});
api.onNavigate(navigate);
api.state().then((s) => {
  controls(s);
  intro();
  navigate("timeline");
});
