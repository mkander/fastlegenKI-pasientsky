/* options.js — innstillingsside.
 * Konfigurasjon lagres i chrome.storage.sync (deles mellom maskiner);
 * lær-tilstand o.l. ligger i chrome.storage.local. */
(function () {
  "use strict";
  const DEFAULTS = {
    headings: ["OVERSKRIFT1", "OVERSKRIFT2", "OVERSKRIFT3", "OVERSKRIFT4"],
    includeHeading: false,
    sourceField: "#responseBox",
    copyButton: "#copyBtn",
    autoFields: true,
    autoMsgFields: true,
    senderName: "",
    senderOffice: "",
    lmgEnabled: false,
    lmgAuto: false
  };
  const DEFAULT_MODEL = "claude-opus-5-5";
  const $ = (id) => document.getElementById(id);

  function sGet(keys) { return new Promise((r) => chrome.storage.sync.get(keys, (v) => { void chrome.runtime.lastError; r(v || {}); })); }
  // Skriv-operasjoner skal feile HØYT: en stille sync-feil (kvote, for stort
  // element) ville ellers vist «Lagret ✔» uten at noe faktisk ble lagret.
  function sSet(obj) {
    return new Promise((res, rej) => chrome.storage.sync.set(obj, () => {
      const err = chrome.runtime.lastError;
      if (err) rej(new Error(err.message)); else res();
    }));
  }
  function sRemove(keys) {
    return new Promise((res, rej) => chrome.storage.sync.remove(keys, () => {
      const err = chrome.runtime.lastError;
      if (err) rej(new Error(err.message)); else res();
    }));
  }
  function lGet(keys) { return new Promise((r) => chrome.storage.local.get(keys, (v) => { void chrome.runtime.lastError; r(v || {}); })); }
  function lSet(obj) { return new Promise((r) => chrome.storage.local.set(obj, () => { void chrome.runtime.lastError; r(); })); }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* ==================== hurtigknapper ==================== */

  const ICONS = window.FLK_ICONS;

  // Forslagsliste for undermeny-feltet: alle navn som er i bruk i skjemaet.
  function refreshGroupList() {
    const dl = $("qbGroupList");
    if (!dl) return;
    const names = new Set();
    for (const inp of document.querySelectorAll(".qb-group")) {
      const v = inp.value.trim();
      if (v) names.add(v);
    }
    dl.textContent = "";
    for (const n of Array.from(names).sort(ICONS.compare)) {
      const o = document.createElement("option");
      o.value = n;
      dl.appendChild(o);
    }
  }

  function qbRow(data) {
    data = data || {};
    const card = el("div", "card qb-card");
    const grid = el("div", "grid");

    const mk = (labelText, inputEl, full) => {
      const wrap = el("div", full ? "full" : "");
      const lab = el("label", "", labelText);
      wrap.appendChild(lab);
      wrap.appendChild(inputEl);
      return wrap;
    };

    const label = el("input"); label.type = "text"; label.placeholder = "Knappetekst"; label.value = data.label || "";
    label.className = "qb-label";

    const view = document.createElement("select");
    view.className = "qb-view";
    for (const [v, t] of [["svar", "Svar"], ["utgaaende", "Utgående"], ["begge", "Begge"]]) {
      const o = document.createElement("option"); o.value = v; o.textContent = t; view.appendChild(o);
    }
    view.value = data.view || "svar";

    const type = document.createElement("select");
    type.className = "qb-type";
    for (const [v, t] of [["mal", "Mal (settes inn direkte)"], ["ki", "KI-stikkord"]]) {
      const o = document.createElement("option"); o.value = v; o.textContent = t; type.appendChild(o);
    }
    type.value = data.type || "mal";

    const del = el("button", "danger small", "Slett");
    del.type = "button";
    del.addEventListener("click", () => card.remove());

    grid.appendChild(mk("Etikett", label));
    grid.appendChild(mk("Visning", view));
    grid.appendChild(mk("Type", type));
    const delWrap = el("div"); delWrap.appendChild(del); grid.appendChild(delWrap);

    const group = el("input"); group.type = "text"; group.className = "qb-group";
    group.placeholder = "Tom = direkte på linjen";
    group.setAttribute("list", "qbGroupList");
    group.value = data.group || "";
    group.addEventListener("change", refreshGroupList);
    grid.appendChild(mk("Undermeny", group));

    const icon = el("input"); icon.type = "text"; icon.className = "qb-icon";
    icon.maxLength = 8;
    icon.value = data.icon || "";
    grid.appendChild(mk("Ikon (tom = auto)", icon));

    const preview = el("div", "qb-preview");
    preview.title = "Slik ser knappen ut i linjen";
    const pWrap = el("div", "qb-preview-wrap");
    pWrap.appendChild(el("label", "", "Forhåndsvisning"));
    pWrap.appendChild(preview);
    grid.appendChild(pWrap);

    const emne = el("input"); emne.type = "text"; emne.className = "qb-emne";
    emne.placeholder = "Emne (brukes i utgående melding, kun for mal)";
    emne.value = data.emne || "";
    grid.appendChild(mk("Emne", emne, true));

    const tekst = document.createElement("textarea");
    tekst.className = "qb-tekst";
    tekst.value = data.tekst || "";
    grid.appendChild(mk("Tekst (mal) / stikkord til KI-en", tekst, true));

    const notat = document.createElement("textarea");
    notat.className = "qb-notat";
    notat.placeholder = "Journalnotat som legges på utklippstavlen (kun for mal – KI lager sitt eget)";
    notat.value = data.notat || "";
    grid.appendChild(mk("Journalnotat", notat, true));

    function refreshVisibility() {
      const isMal = type.value === "mal";
      emne.parentElement.style.display = isMal && view.value !== "svar" ? "" : "none";
      notat.parentElement.style.display = isMal ? "" : "none";
      tekst.placeholder = isMal
        ? "Hele meldingsteksten, inkl. Hei! og {signatur} (byttes med hilsenen fra Avsender)"
        : "Stikkord til KI-en, feks «alle prøver normale, kort»";
    }
    type.addEventListener("change", refreshVisibility);
    view.addEventListener("change", refreshVisibility);
    refreshVisibility();

    function refreshPreview() {
      const b = { label: label.value.trim(), tekst: tekst.value, emne: emne.value, type: type.value };
      const auto = ICONS.iconFor(b);
      icon.placeholder = auto;
      const shown = icon.value.trim() || auto;
      const g = group.value.trim();
      preview.textContent = (g ? ICONS.groupIcon(g) + " " + g + " ▸ " : "") +
        shown + " " + (b.label || "…") + (b.type === "ki" ? " ✨" : "");
    }
    for (const x of [label, tekst, emne, icon, group]) x.addEventListener("input", refreshPreview);
    type.addEventListener("change", refreshPreview);
    refreshPreview();

    card.appendChild(grid);
    return card;
  }

  async function renderQb() {
    const all = await sGet(null);
    const list = $("qbList");
    list.textContent = "";
    Object.keys(all)
      .filter((k) => k.indexOf("qb.") === 0)
      .map((k) => all[k])
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .forEach((b) => list.appendChild(qbRow(b)));
    refreshGroupList();
  }

  function collectQb() {
    const out = {};
    let i = 0;
    for (const card of document.querySelectorAll(".qb-card")) {
      const label = card.querySelector(".qb-label").value.trim();
      if (!label) continue;
      i++;
      out["qb." + i] = {
        label,
        view: card.querySelector(".qb-view").value,
        type: card.querySelector(".qb-type").value,
        emne: card.querySelector(".qb-emne").value.trim(),
        tekst: card.querySelector(".qb-tekst").value,
        notat: card.querySelector(".qb-notat").value,
        group: card.querySelector(".qb-group").value.trim(),
        icon: card.querySelector(".qb-icon").value.trim(),
        order: i
      };
    }
    return out;
  }

  /* ==================== hotstrings ==================== */

  // Lagret verdi: ren tekst (standard: etter skilletegn, ingen hurtigtast)
  // eller { text, trigger: "instant"?, hotkey? }.
  function hsNorm(v) {
    if (typeof v === "string") return { text: v, trigger: "delim", hotkey: "" };
    if (v && typeof v === "object") {
      return {
        text: typeof v.text === "string" ? v.text : "",
        trigger: v.trigger === "instant" ? "instant" : "delim",
        hotkey: typeof v.hotkey === "string" ? v.hotkey : ""
      };
    }
    return { text: "", trigger: "delim", hotkey: "" };
  }

  // Samme normalisering som i hotstrings.js: "Ctrl+Alt+Shift+Meta+<tast>",
  // der tasten er fysisk tast (e.code) med "Key"/"Digit" fjernet.
  const MODIFIER_CODES = /^(Control|Shift|Alt|Meta|OS)(Left|Right)?$|^(CapsLock|NumLock|ScrollLock|Fn|FnLock|AltGraph)$/;
  function hotkeyFromEvent(e) {
    const code = e.code || "";
    if (!code || MODIFIER_CODES.test(code)) return "";
    const name = code.replace(/^Key(?=[A-Z]$)/, "").replace(/^Digit(?=\d$)/, "");
    const mods = [];
    if (e.ctrlKey) mods.push("Ctrl");
    if (e.altKey) mods.push("Alt");
    if (e.shiftKey) mods.push("Shift");
    if (e.metaKey) mods.push("Meta");
    return mods.concat(name).join("+");
  }

  // Returnerer feilmelding (hurtigtasten kan ikke brukes), advarsel, eller "".
  function hotkeyProblem(hk) {
    const parts = hk.split("+");
    const key = parts[parts.length - 1];
    const mods = parts.slice(0, -1);
    const strong = mods.some((m) => m === "Ctrl" || m === "Alt" || m === "Meta");
    const bareOk = /^Numpad/.test(key) || /^F\d{1,2}$/.test(key);
    if (!strong && !bareOk) {
      return { error: "«" + hk + "» kan ikke brukes alene — da kan du ikke skrive tegnet. Bruk numpad, en F-tast, eller legg til Ctrl/Alt." };
    }
    if (mods.indexOf("Ctrl") !== -1 && mods.indexOf("Alt") !== -1 && /^[A-Z0-9]$/.test(key)) {
      return { warning: "«" + hk + "» er det samme som AltGr på norsk tastatur og kan ta over tegn som @, {, $ og €." };
    }
    return {};
  }

  function hotkeyInput(value) {
    const inp = el("input");
    inp.type = "text";
    inp.className = "hs-hotkey";
    inp.readOnly = true;
    inp.placeholder = "Hurtigtast (klikk og trykk)";
    inp.title = "Klikk og trykk tastekombinasjonen. Delete/Backspace fjerner, Esc avbryter.";
    inp.value = value || "";
    inp.addEventListener("focus", () => { inp.dataset.prev = inp.value; inp.placeholder = "Trykk tast…"; });
    inp.addEventListener("blur", () => { inp.placeholder = "Hurtigtast (klikk og trykk)"; });
    inp.addEventListener("keydown", (e) => {
      const plain = !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
      if (plain && e.key === "Tab") return; // la Tab navigere videre
      e.preventDefault();
      e.stopPropagation();
      if (plain && e.key === "Escape") { inp.value = inp.dataset.prev || ""; inp.blur(); return; }
      if (plain && (e.key === "Backspace" || e.key === "Delete")) { inp.value = ""; return; }
      const hk = hotkeyFromEvent(e);
      if (hk) inp.value = hk;
    });
    return inp;
  }

  function hsRow(code, value) {
    const v = hsNorm(value);
    const row = el("div", "hs-grid hs-row");
    const codeIn = el("input"); codeIn.type = "text"; codeIn.className = "hs-code";
    codeIn.placeholder = "kode (feks mvh)"; codeIn.value = code || "";
    const textIn = document.createElement("textarea");
    textIn.className = "hs-text";
    textIn.placeholder = "Tekst som settes inn. {dato} og {kursor} kan brukes.";
    textIn.value = v.text;

    const opts = el("div", "hs-opts");
    const trig = document.createElement("select");
    trig.className = "hs-trigger";
    trig.title = "Når koden skal byttes ut med teksten";
    for (const [val, label] of [["delim", "Etter mellomrom/enter/tab"], ["instant", "Umiddelbart"]]) {
      const o = document.createElement("option");
      o.value = val; o.textContent = label;
      trig.appendChild(o);
    }
    trig.value = v.trigger;
    opts.appendChild(trig);
    opts.appendChild(hotkeyInput(v.hotkey));

    const del = el("button", "danger small", "Slett");
    del.type = "button";
    del.addEventListener("click", () => row.remove());
    row.appendChild(codeIn);
    row.appendChild(textIn);
    row.appendChild(opts);
    row.appendChild(del);
    return row;
  }

  async function renderHs() {
    const all = await sGet(null);
    const list = $("hsList");
    list.textContent = "";
    Object.keys(all)
      .filter((k) => k.indexOf("hs.") === 0)
      .sort()
      .forEach((k) => list.appendChild(hsRow(k.slice(3), all[k])));
  }

  // Returnerer { out, errors, warnings }. Feil stopper lagringen.
  function collectHs() {
    const out = {};
    const errors = [];
    const warnings = [];
    const hkSeen = {};
    const rows = [];
    for (const row of document.querySelectorAll(".hs-row")) {
      const code = row.querySelector(".hs-code").value.trim().toLowerCase();
      const text = row.querySelector(".hs-text").value;
      const trigger = row.querySelector(".hs-trigger").value;
      const hotkey = row.querySelector(".hs-hotkey").value.trim();
      if (!code && !text && !hotkey) continue; // tom rad
      if (!code) { errors.push("En hotstring mangler kode (legg inn en kode, gjerne en «dummy»-kode hvis du bare bruker hurtigtasten)."); continue; }
      if (/\s/.test(code)) { errors.push("Koden «" + code + "» kan ikke inneholde mellomrom."); continue; }
      if (!text) continue;
      if (("hs." + code) in out) { errors.push("Koden «" + code + "» er brukt flere ganger."); continue; }
      if (hotkey) {
        const p = hotkeyProblem(hotkey);
        if (p.error) errors.push(p.error);
        if (p.warning) warnings.push(p.warning);
        if (hkSeen[hotkey]) errors.push("Hurtigtasten «" + hotkey + "» er brukt på både «" + hkSeen[hotkey] + "» og «" + code + "».");
        else hkSeen[hotkey] = code;
      }
      rows.push({ code, trigger });
      out["hs." + code] = (trigger === "instant" || hotkey)
        ? Object.assign({ text }, trigger === "instant" ? { trigger: "instant" } : {}, hotkey ? { hotkey } : {})
        : text; // standardvalg lagres som ren tekst, som før
    }
    for (const a of rows) {
      if (a.trigger !== "instant") continue;
      for (const b of rows) {
        if (b.code !== a.code && b.code.indexOf(a.code) === 0) {
          warnings.push("«" + b.code + "» nås aldri, fordi «" + a.code + "» utløses umiddelbart når du skriver starten av den.");
        }
      }
    }
    return { out, errors, warnings };
  }

  /* ==================== domener ==================== */

  function cleanDomain(d) {
    return String(d || "")
      .trim().toLowerCase()
      .replace(/^[a-z]+:\/\//, "")
      .replace(/\/.*$/, "")
      .replace(/^\*\.?/, "");
  }
  function patternsFor(d) { return ["https://" + d + "/*", "https://*." + d + "/*"]; }

  // Domener hotstrings kan brukes på: de faste (PasientSky, FastlegeKI) og de
  // valgfrie i manifestet. Utvidelsen ber ikke om tilgang til alle nettsteder,
  // så et nytt domene krever en ny versjon (legg det i optional_host_permissions).
  function domainOf(pattern) {
    const m = /^[a-z*]+:\/\/(?:\*\.)?([^/*]+)\//.exec(pattern);
    return m ? m[1] : "";
  }
  const ALLOWED_DOMAINS = (() => {
    const man = chrome.runtime.getManifest();
    const pats = [].concat(man.host_permissions || [], man.optional_host_permissions || []);
    const out = [];
    for (const p of pats) {
      const d = domainOf(p);
      if (d && d !== "api.anthropic.com" && out.indexOf(d) === -1) out.push(d);
    }
    return out;
  })();
  function isAllowedDomain(d) {
    return ALLOWED_DOMAINS.some((a) => d === a || d.endsWith("." + a));
  }
  function hasPerm(pats) {
    return new Promise((r) => {
      try { chrome.permissions.contains({ origins: pats }, (ok) => { void chrome.runtime.lastError; r(!!ok); }); }
      catch (e) { r(false); }
    });
  }
  function refreshHotstrings() {
    try { chrome.runtime.sendMessage({ action: "flkRefreshHotstrings" }, () => void chrome.runtime.lastError); } catch (e) {}
  }

  // Forslag i domenefeltet og oversikt over hva som er tillatt
  try {
    const dl = $("domAllowed");
    for (const d of ALLOWED_DOMAINS) { const o = document.createElement("option"); o.value = d; dl.appendChild(o); }
    $("domAllowedText").textContent = ALLOWED_DOMAINS.join(", ");
  } catch (e) {}

  async function renderDomains() {
    const { hsDomains } = await sGet("hsDomains");
    const domains = Array.isArray(hsDomains) ? hsDomains : [];
    const list = $("domList");
    list.textContent = "";
    for (const d of domains) {
      const row = el("div", "dom-row");
      row.appendChild(el("span", "dom-name", d));
      const ok = await hasPerm(patternsFor(d));
      if (!isAllowedDomain(d)) {
        row.appendChild(el("span", "dom-warn", "ikke tillatt i denne versjonen av utvidelsen"));
      } else if (!ok) {
        row.appendChild(el("span", "dom-warn", "mangler tillatelse på denne maskinen"));
        const grant = el("button", "secondary small", "Gi tilgang");
        grant.type = "button";
        grant.addEventListener("click", () => {
          chrome.permissions.request({ origins: patternsFor(d) }, (granted) => {
            void chrome.runtime.lastError;
            if (granted) refreshHotstrings();
            renderDomains();
          });
        });
        row.appendChild(grant);
      }
      const del = el("button", "danger small", "Fjern");
      del.type = "button";
      del.addEventListener("click", async () => {
        try {
          const cur = (await sGet("hsDomains")).hsDomains || [];
          await sSet({ hsDomains: cur.filter((x) => x !== d) });
        } catch (err) { alert("Lagring feilet: " + err.message); }
        renderDomains();
      });
      row.appendChild(del);
      list.appendChild(row);
    }
  }

  $("domAdd").addEventListener("click", () => {
    const d = cleanDomain($("domNew").value);
    if (!d || d.indexOf(".") === -1) { alert("Skriv et gyldig domene, feks " + (ALLOWED_DOMAINS[0] || "pasientsky.no")); return; }
    if (!isAllowedDomain(d)) {
      alert("Hotstrings kan bare brukes på disse nettstedene: " + ALLOWED_DOMAINS.join(", ") +
        ". Et nytt nettsted må legges inn i en ny versjon av utvidelsen.");
      return;
    }
    // permissions.request må skje i selve klikk-handleren (user gesture)
    chrome.permissions.request({ origins: patternsFor(d) }, async (granted) => {
      void chrome.runtime.lastError;
      if (!granted) { alert("Tillatelsen ble avvist – domenet ble ikke lagt til."); return; }
      try {
        const cur = (await sGet("hsDomains")).hsDomains || [];
        if (cur.indexOf(d) === -1) {
          cur.push(d);
          await sSet({ hsDomains: cur });
        }
      } catch (err) { alert("Lagring feilet: " + err.message); return; }
      $("domNew").value = "";
      refreshHotstrings();
      renderDomains();
    });
  });

  /* ==================== koblingsstatus ==================== */

  async function renderMap() {
    const { fieldMap, settings } = await sGet(["fieldMap", "settings"]);
    const { lastFill } = await lGet("lastFill");
    const map = Array.isArray(fieldMap) ? fieldMap : [];
    const s = Object.assign({}, DEFAULTS, settings || {});
    const lines = [];
    if (s.autoFields !== false) {
      lines.push("Journalfelter: finnes automatisk.");
      if (lastFill && Array.isArray(lastFill.filled)) {
        const when = new Date(lastFill.at).toLocaleString("no-NO");
        const got = lastFill.filled.map(([i, label]) => (s.headings[i] || "del " + (i + 1)) + " → " + (label || "felt " + (i + 1)));
        lines.push("Sist utfylt " + when + ": " + (got.join(", ") || "ingen"));
        if (lastFill.missing && lastFill.missing.length) {
          lines.push("Fant ikke felt for: " + lastFill.missing.map((i) => s.headings[i] || "del " + (i + 1)).join(", "));
        }
      }
      if (!map.some((m) => m && m.selector)) { $("mapStatus").textContent = lines.join("\n"); return; }
      lines.push("", "Manuelt koblet (går foran):");
    } else if (!map.some((m) => m && m.selector)) {
      $("mapStatus").textContent = "Journalfelter: ingen koblet ennå (automatisk gjenkjenning er av).";
      return;
    }
    for (let i = 0; i < 4; i++) {
      const e = map[i];
      if (e && e.selector) {
        const hint = e.attrs && (e.attrs.ariaLabel || e.attrs.placeholder || e.attrs.labelText || e.attrs.name);
        lines.push("Felt " + (i + 1) + ": " + (hint ? hint + "  " : "") + "[" + e.selector + "]");
      } else {
        lines.push("Felt " + (i + 1) + ": (ikke koblet)");
      }
    }
    $("mapStatus").textContent = lines.join("\n");
  }

  async function renderDialog() {
    const { dialogMap, outgoingMap, hnOutMap, hnReplyMap, hnRxMap } =
      await sGet(["dialogMap", "outgoingMap", "hnOutMap", "hnReplyMap", "hnRxMap"]);
    const rx = hnRxMap || {};
    const dm = dialogMap || {};
    const om = outgoingMap || {};
    const ho = hnOutMap || {};
    const hr = hnReplyMap || {};
    const line = (label, e) => {
      if (!e || !e.selector) return label + ": (ikke koblet)";
      const hint = e.attrs && (e.attrs.text || e.attrs.ariaLabel || e.attrs.placeholder || e.attrs.labelText || e.attrs.name);
      return label + ": " + (hint ? hint + "  " : "") + "[" + e.selector + "]";
    };
    const { settings } = await sGet("settings");
    const autoMsg = !(settings && settings.autoMsgFields === false);
    $("dialogStatus").textContent =
      (autoMsg ? "Meldingsfelt: finnes automatisk. Manuelle koblinger under går foran.\n\n" : "") +
      line("Dialog – pasientmelding", dm.message) + "\n" +
      line("Dialog – svarfelt", dm.reply) + "\n" +
      line("Ny melding – emnefelt", om.subject) + "\n" +
      line("Ny melding – tekstfelt", om.body) + "\n" +
      line("eKontakt – emnefelt", ho.subject) + "\n" +
      line("eKontakt – tekstfelt", ho.body) + "\n" +
      line("Helsenorge-svar – pasientmelding", hr.message) + "\n" +
      line("Helsenorge-svar – svarfelt", hr.reply) + "\n" +
      line("Reseptfornyelse – legemiddelliste", rx.message) + "\n" +
      line("Reseptfornyelse – Beskjed-felt", rx.reply);
  }

  /* ==================== avsender ==================== */

  function renderSig() {
    const name = $("senderName").value.trim();
    const office = $("senderOffice").value.trim();
    const el = $("sigPreview");
    el.textContent = name
      ? "Hilsen " + name + (office ? "\n" + office : "")
      : "(Skriv inn navnet ditt – KI-en lager ikke meldinger uten avsender.)";
    el.style.color = name ? "" : "#b3261e";
  }
  $("senderName").addEventListener("input", renderSig);
  $("senderOffice").addEventListener("input", renderSig);

  /* ==================== last inn / lagre ==================== */

  try { $("version").textContent = chrome.runtime.getManifest().version; } catch (e) {}

  async function load() {
    const { settings, ai } = await sGet(["settings", "ai"]);
    const s = Object.assign({}, DEFAULTS, settings || {});
    $("h1").value = s.headings[0] || "";
    $("h2").value = s.headings[1] || "";
    $("h3").value = s.headings[2] || "";
    $("h4").value = s.headings[3] || "";
    $("includeHeading").checked = !!s.includeHeading;
    $("autoFields").checked = s.autoFields !== false;
    $("autoMsgFields").checked = s.autoMsgFields !== false;
    $("senderName").value = s.senderName || "";
    $("senderOffice").value = s.senderOffice || "";
    $("lmgEnabled").checked = s.lmgEnabled === true;
    $("lmgAuto").checked = s.lmgAuto === true;
    renderSig();
    $("sourceField").value = s.sourceField || "#responseBox";
    $("copyButton").value = s.copyButton || "#copyBtn";
    const a = ai || {};
    $("apiKey").value = a.apiKey || "";
    $("aiModel").value = a.model || DEFAULT_MODEL;
    $("aiConsent").checked = a.consent === true;
    renderQb();
    renderHs();
    renderDomains();
    renderMap();
    renderDialog();
  }

  async function save() {
    const settings = {
      headings: [$("h1").value, $("h2").value, $("h3").value, $("h4").value].map((x) => x.trim()),
      includeHeading: $("includeHeading").checked,
      autoFields: $("autoFields").checked,
      autoMsgFields: $("autoMsgFields").checked,
      senderName: $("senderName").value.trim(),
      senderOffice: $("senderOffice").value.trim(),
      lmgEnabled: $("lmgEnabled").checked,
      lmgAuto: $("lmgAuto").checked,
      sourceField: $("sourceField").value.trim() || "#responseBox",
      copyButton: $("copyButton").value.trim() || "#copyBtn"
    };
    const ai = {
      apiKey: $("apiKey").value.trim(),
      model: $("aiModel").value || DEFAULT_MODEL,
      consent: $("aiConsent").checked // bekreftet opplysningen om hva som sendes til Anthropic
    };

    const qb = collectQb();
    const hsRes = collectHs();
    const hs = hsRes.out;
    const st = $("status");
    if (hsRes.errors.length) {
      st.style.color = "#b3261e";
      st.textContent = "Ikke lagret: " + hsRes.errors.join(" ");
      return;
    }

    // fjern qb./hs.-nøkler som ikke lenger finnes i skjemaet
    const all = await sGet(null);
    const stale = Object.keys(all).filter(
      (k) => (k.indexOf("qb.") === 0 && !(k in qb)) || (k.indexOf("hs.") === 0 && !(k in hs))
    );

    try {
      if (stale.length) await sRemove(stale);
      await sSet(Object.assign({ settings, ai }, qb, hs));
      if (hsRes.warnings.length) {
        st.style.color = "#a15c00";
        st.textContent = "Lagret ✔ — merk: " + hsRes.warnings.join(" ");
      } else {
        st.style.color = "";
        st.textContent = "Lagret ✔";
        setTimeout(() => (st.textContent = ""), 2000);
      }
    } catch (err) {
      st.style.color = "#b3261e";
      st.textContent = "Lagring feilet: " + (err && err.message ? err.message : err);
    }
    renderQb();
    renderHs();
  }

  /* ==================== eksport / import ==================== */

  const EXPORT_KEYS = ["settings", "ai", "fieldMap", "dialogMap", "outgoingMap", "hnOutMap", "hnReplyMap", "hnRxMap", "hsDomains"];
  function exportable(k) {
    return EXPORT_KEYS.indexOf(k) !== -1 || k.indexOf("hs.") === 0 || k.indexOf("qb.") === 0;
  }

  $("exportBtn").addEventListener("click", async () => {
    const all = await sGet(null);
    const out = {};
    for (const k of Object.keys(all)) if (exportable(k)) out[k] = all[k];
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "fastlegeki-innstillinger.json";
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $("importBtn").addEventListener("click", () => $("importFile").click());
  $("importFile").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const out = {};
      for (const k of Object.keys(data)) if (exportable(k)) out[k] = data[k];
      if (!Object.keys(out).length) throw new Error("Fant ingen gjenkjente innstillinger i filen.");
      // fjern eksisterende hs./qb. før import, så filen blir fasit
      const all = await sGet(null);
      const stale = Object.keys(all).filter((k) => k.indexOf("hs.") === 0 || k.indexOf("qb.") === 0);
      if (stale.length) await sRemove(stale);
      await sSet(out);
      refreshHotstrings();
      alert("Innstillinger importert. Nye hotstring-domener kan trenge «Gi tilgang» på denne maskinen.");
      load();
    } catch (err) {
      alert("Import feilet: " + (err && err.message ? err.message : err));
    }
  });

  /* ==================== knapper ==================== */

  $("qbAdd").addEventListener("click", () => $("qbList").appendChild(qbRow()));
  $("hsAdd").addEventListener("click", () => $("hsList").appendChild(hsRow()));
  $("save").addEventListener("click", save);
  $("restoreDefaults").addEventListener("click", () => {
    $("h1").value = DEFAULTS.headings[0];
    $("h2").value = DEFAULTS.headings[1];
    $("h3").value = DEFAULTS.headings[2];
    $("h4").value = DEFAULTS.headings[3];
  });
  $("resetMap").addEventListener("click", async () => {
    try {
      await sSet({ fieldMap: [] });
      await lSet({ learnState: { active: false, index: 0 } });
    } catch (err) { alert("Lagring feilet: " + err.message); }
    renderMap();
  });
  $("resetDialog").addEventListener("click", async () => {
    try {
      await sSet({ dialogMap: {} });
      await lSet({ dialogLearn: { active: false, step: 0 } });
    } catch (err) { alert("Lagring feilet: " + err.message); }
    renderDialog();
  });
  $("resetOutgoing").addEventListener("click", async () => {
    try {
      await sSet({ outgoingMap: {} });
      await lSet({ outgoingLearn: { active: false, step: 0 } });
    } catch (err) { alert("Lagring feilet: " + err.message); }
    renderDialog();
  });
  $("resetHn").addEventListener("click", async () => {
    try {
      await sSet({ hnOutMap: {}, hnReplyMap: {}, hnRxMap: {} });
      await lSet({ hnOutLearn: { active: false, step: 0 }, hnReplyLearn: { active: false, step: 0 }, hnRxLearn: { active: false, step: 0 } });
    } catch (err) { alert("Lagring feilet: " + err.message); }
    renderDialog();
  });

  chrome.storage.onChanged.addListener((c, area) => {
    if (area === "local" && c.lastFill) renderMap();
    if (area !== "sync") return;
    if (c.fieldMap || c.settings) renderMap();
    if (c.dialogMap || c.outgoingMap || c.hnOutMap || c.hnReplyMap || c.hnRxMap || c.settings) renderDialog();
    if (c.hsDomains) renderDomains();
  });

  load();
})();
