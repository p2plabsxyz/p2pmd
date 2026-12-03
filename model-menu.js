// The model menu under Local AI's prompt: Automatic, or one of the
// person's models, kept for this app alone. P2PMD and PeerPad have the same
// file, so keep the two alike.
//
// The top half is plain logic, tested without a page. createModelMenu draws
// the pill and its menu.

export const AUTOMATIC = "";

const PICTURES = "Reads pictures";
const AUTOMATIC_NOTE = "Picks a model for each prompt";
const GONE_NOTICE = "The model picked here is not available now, so Automatic is on.";
// How long a run waits for the list before it goes on with what it has.
const LIST_WAIT_MS = 3000;

export function storageKey(appId) {
  return `peersky:model:${appId}`;
}

// Text from PeerSky, kept short and on one line.
function plain(value, max) {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim().slice(0, max) : "";
}

// What was picked for this app: a model's id, AUTOMATIC, or null when nothing
// was picked here yet and Settings' choice holds.
export function savedChoice(appId, storage) {
  try {
    const value = storage?.getItem(storageKey(appId));
    return typeof value === "string" && value.length <= 200 ? value : null;
  } catch {
    return null;
  }
}

export function saveChoice(appId, id, storage) {
  try { storage?.setItem(storageKey(appId), id); } catch { }
}

// The list window._llmBridge.models() gives, with only what the menu shows.
export function cleanList(raw) {
  const models = Array.isArray(raw?.models) ? raw.models : [];
  return {
    builtin: raw?.builtin === true,
    selected: typeof raw?.selected === "string" ? raw.selected : AUTOMATIC,
    models: models
      .filter((m) => m && typeof m.id === "string" && m.id && m.id.length <= 200)
      .slice(0, 100)
      .map((m) => ({
        id: m.id,
        name: plain(m.name, 120) || "Model",
        where: plain(m.where, 80),
        vision: m.vision === true
      }))
  };
}

// The model a run uses: the one picked here while it is still there,
// Settings' choice when nothing was picked here, and Automatic when the pick
// is gone. An empty list says nothing is gone: AI may be off, or the engine
// not up yet.
export function resolveChoice(saved, list) {
  if (!list?.builtin) return { model: AUTOMATIC, gone: false };
  const wanted = saved ?? list.selected;
  if (wanted === AUTOMATIC || !list.models.length) return { model: wanted, gone: false };
  if (list.models.some((m) => m.id === wanted)) return { model: wanted, gone: false };
  return { model: AUTOMATIC, gone: saved != null };
}

// The rows of the menu, Automatic first.
export function menuEntries(list, current) {
  const rows = [{ id: AUTOMATIC, label: "Automatic", note: AUTOMATIC_NOTE, vision: false, checked: current === AUTOMATIC }];
  for (const m of list?.models || []) {
    rows.push({ id: m.id, label: m.where ? `${m.name} \u00b7 ${m.where}` : m.name, note: "", vision: m.vision, checked: m.id === current });
  }
  return rows;
}

// What the pill says: Automatic, the model's name, or with another server,
// the model it runs.
export function pillText(list, current) {
  if (!list) return "Automatic";
  if (!list.builtin) return list.models[0]?.name || "";
  if (current === AUTOMATIC) return "Automatic";
  return list.models.find((m) => m.id === current)?.name || "Automatic";
}

// Where an answer runs, from the route PeerSky sends with the first piece of
// it or with the model info: "Qwen3.5 9B on Studio". With Automatic the
// route names the model it picked.
export function routeText(route, name = "") {
  const r = route && typeof route === "object" ? route : null;
  const model = routeModel(r, name);
  if (!r) return model;
  const stages = Array.isArray(r.stages) ? r.stages : [];
  let where;
  if (r.public === true) where = "the public mesh";
  else if (r.mode === "pipeline" && stages.length > 1) where = `${stages.length} devices`;
  else if (r.local === true) where = "this computer";
  else where = plain(r.executorName, 64) || "another device";
  const place = r.mode === "pipeline" && stages.length > 1 && r.public !== true ? `split across ${where}` : `on ${where}`;
  return model ? `${model} ${place}` : place.charAt(0).toUpperCase() + place.slice(1);
}

// The model a route names: the one Automatic picked, else `name`. By its
// name, which PeerSky gives as AI Chat shows it (@p2plabs/peer-llm/model-name):
// "Qwen3.5 0.8B", never an alias such as "qwen3.5-0.8b:q4_k_m".
export function routeModel(route, name = "") {
  const picked = route?.choice && typeof route.choice === "object" ? route.choice.model : null;
  return plain((picked && (picked.name || picked.alias)) || (typeof route?.model === "string" ? route.model : "") || name, 120);
}

// Where an answer went on after the device running it stopped: "Qwen3.5 4B
// continued on Mac mini". The model it began with, unless the mesh picked
// another to go on with.
export function movedText(recovered, name = "") {
  const r = recovered && typeof recovered === "object" ? recovered : {};
  const model = plain((r.model && typeof r.model === "object" && (r.model.name || r.model.alias)) || name, 120);
  const device = plain(r.toName, 64) || "another device";
  return model ? `${model} continued on ${device}` : `Continued on ${device}`;
}

// The memory an answer holds while it runs, from the route's devices: "1.9 GB
// memory in use" on one device, "MacBook 3.1 GB \u00b7 Studio 5.2 GB memory in
// use" split across several. "" when the route does not say.
export function memoryInUse(route) {
  const devices = Array.isArray(route?.devices) ? route.devices.filter((d) => d && Number.isFinite(d.bytes) && d.bytes > 0) : [];
  if (!devices.length) return "";
  const size = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (devices.length === 1) return `${size(devices[0].bytes)} memory in use`;
  return `${devices.slice(0, 8).map((d) => `${plain(d.name, 40) || "Device"} ${size(d.bytes)}`).join(" \u00b7 ")} memory in use`;
}

// The pill and its menu, drawn into `mount`. model() is what a run passes as
// `model`: a model's id, AUTOMATIC, or undefined to leave it to Settings.
export function createModelMenu({ appId, mount, onNotice = () => {} }) {
  const doc = mount.ownerDocument;
  const win = doc.defaultView;
  const storage = (() => { try { return win.localStorage; } catch { return null; } })();
  const bridge = () => win._llmBridge;

  let list = null;
  let current = savedChoice(appId, storage);
  let loading = null;
  let settled = false;
  // Which item takes the focus when the menu opens.
  let openFocus = "checked";

  const pill = doc.createElement("button");
  pill.type = "button";
  pill.className = "model-pill";
  pill.setAttribute("aria-haspopup", "menu");
  pill.setAttribute("aria-expanded", "false");
  const pillLabel = doc.createElement("span");
  pillLabel.className = "model-pill-text";
  pillLabel.textContent = "Automatic";
  const arrow = doc.createElement("span");
  arrow.className = "model-pill-arrow";
  arrow.setAttribute("aria-hidden", "true");
  pill.append(pillLabel, arrow);

  // With another server, its model, and nothing to pick.
  const fixed = doc.createElement("span");
  fixed.className = "model-pill model-pill-fixed";

  // In the top layer, so the panel's own scrolling never cuts it off.
  const menu = doc.createElement("div");
  menu.className = "model-list";
  menu.id = `model-list-${appId}`;
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Model");
  const canPop = typeof menu.showPopover === "function";
  if (canPop) {
    menu.popover = "auto";
    // The browser opens and closes it from the pill, which a click outside
    // the menu or Esc closes too.
    pill.popoverTargetElement = menu;
  }
  pill.setAttribute("aria-controls", menu.id);
  pill.hidden = true;
  fixed.hidden = true;
  mount.append(pill, fixed);
  if (canPop) doc.body.append(menu);

  function items() {
    return [...menu.querySelectorAll(".model-item")];
  }

  function render() {
    if (list && !list.builtin) {
      const name = pillText(list, current);
      pill.hidden = true;
      fixed.hidden = !name;
      fixed.textContent = name;
      fixed.title = name ? `Model: ${name}` : "";
      return;
    }
    fixed.hidden = true;
    pill.hidden = !settled || !canPop || !bridge()?.models;
    const shown = current ?? AUTOMATIC;
    const name = pillText(list, shown);
    pillLabel.textContent = name;
    pill.title = `Model: ${name}`;
    pill.setAttribute("aria-label", `Model: ${name}`);

    const focused = doc.activeElement?.closest?.(".model-item")?.dataset.id;
    menu.replaceChildren();
    for (const row of menuEntries(list, shown)) {
      const item = doc.createElement("button");
      item.type = "button";
      item.className = "model-item";
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", String(row.checked));
      item.tabIndex = -1;
      item.dataset.id = row.id;
      const check = doc.createElement("span");
      check.className = "model-item-check";
      check.setAttribute("aria-hidden", "true");
      const text = doc.createElement("span");
      text.className = "model-item-text";
      const label = doc.createElement("span");
      label.className = "model-item-name";
      label.textContent = row.label;
      text.append(label);
      if (row.note) {
        const note = doc.createElement("span");
        note.className = "model-item-note";
        note.textContent = row.note;
        text.append(note);
      }
      item.append(check, text);
      if (row.vision) {
        const mark = doc.createElement("span");
        mark.className = "model-item-pictures";
        mark.title = PICTURES;
        const words = doc.createElement("span");
        words.className = "model-sr";
        words.textContent = PICTURES;
        mark.append(words);
        item.append(mark);
      }
      item.addEventListener("click", () => choose(row.id));
      menu.append(item);
      if (focused != null && focused === row.id) item.focus();
    }
  }

  function choose(id) {
    current = id;
    saveChoice(appId, id, storage);
    close();
    render();
    pill.focus();
  }

  // Above the pill, or below it when there is no room above.
  function place() {
    const rect = pill.getBoundingClientRect();
    const height = menu.offsetHeight;
    const width = menu.offsetWidth;
    const above = rect.top - height - 6;
    const top = above >= 8 ? above : Math.min(rect.bottom + 6, win.innerHeight - height - 8);
    menu.style.top = `${Math.max(8, top)}px`;
    menu.style.left = `${Math.max(8, Math.min(rect.left, win.innerWidth - width - 8))}px`;
  }

  function isOpen() {
    return canPop && menu.matches(":popover-open");
  }

  function close() {
    if (isOpen()) menu.hidePopover();
  }

  function focusItem(which) {
    const all = items();
    if (!all.length) return;
    const at = all.indexOf(doc.activeElement);
    let next;
    if (which === "first") next = 0;
    else if (which === "last") next = all.length - 1;
    else if (which === "next") next = at < 0 ? 0 : (at + 1) % all.length;
    else if (which === "previous") next = at < 0 ? all.length - 1 : (at - 1 + all.length) % all.length;
    else next = Math.max(0, all.findIndex((el) => el.getAttribute("aria-checked") === "true"));
    all[next].focus();
  }

  pill.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    openFocus = event.key === "ArrowDown" ? "checked" : "last";
    // As a click does, so the browser knows the pill opened it.
    if (!isOpen()) pill.click();
  });
  menu.addEventListener("keydown", (event) => {
    const keys = { ArrowDown: "next", ArrowUp: "previous", Home: "first", End: "last" };
    if (keys[event.key]) {
      event.preventDefault();
      focusItem(keys[event.key]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      pill.focus();
    } else if (event.key === "Tab") {
      close();
    }
  });
  if (canPop) {
    menu.addEventListener("beforetoggle", (event) => {
      if (event.newState === "open") render();
    });
    menu.addEventListener("toggle", (event) => {
      const opened = event.newState === "open";
      pill.setAttribute("aria-expanded", String(opened));
      if (!opened) {
        win.removeEventListener("resize", place);
        win.removeEventListener("scroll", place, true);
        openFocus = "checked";
        return;
      }
      place();
      focusItem(openFocus);
      win.addEventListener("resize", place);
      win.addEventListener("scroll", place, true);
      // A fresh list, for a model that came or went since.
      refresh().then(() => { if (isOpen()) place(); });
    });
  }

  // The list from PeerSky. A pick that is gone falls back to Automatic, and
  // the page says so.
  function refresh() {
    if (loading) return loading;
    const api = bridge();
    if (!api?.models) {
      settled = true;
      render();
      return Promise.resolve();
    }
    loading = (async () => {
      try {
        list = cleanList(await api.models());
        const { model, gone } = resolveChoice(savedChoice(appId, storage), list);
        if (gone) {
          saveChoice(appId, AUTOMATIC, storage);
          onNotice(GONE_NOTICE);
        }
        current = model;
      } catch {
        // Kept as it was: the next run asks again.
      } finally {
        loading = null;
        settled = true;
        render();
      }
    })();
    return loading;
  }

  // Up to date before a run, without holding it up for long.
  async function ready() {
    let timer = null;
    await Promise.race([
      refresh(),
      new Promise((resolve) => { timer = win.setTimeout(resolve, LIST_WAIT_MS); })
    ]);
    win.clearTimeout(timer);
  }

  function model() {
    if (list && !list.builtin) return undefined;
    return current ?? undefined;
  }

  // A model a run asked for before, as Retry does, while it is still there;
  // Automatic otherwise, which the page is told.
  function check(id) {
    if (id == null || !list || !list.builtin) return id;
    const { model: usable, gone } = resolveChoice(id, list);
    if (gone) onNotice(GONE_NOTICE);
    return usable;
  }

  // A model's name, for the status line before PeerSky says where it runs.
  function nameOf(id) {
    return list?.models.find((m) => m.id === id)?.name || "";
  }

  // The list is asked for when the panel opens, and before each run, not as
  // the page loads: asking starts PeerSky's AI engine.
  render();
  return { model, ready, refresh, check, nameOf, close };
}
