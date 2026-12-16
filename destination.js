/* destination.js — kjører på PasientSky (pasientsky.no), i ALLE frames.
 *
 * To moduser:
 *   - Lær-felt-modus: bruker klikker på de 4 journalfeltene i rekkefølge.
 *     Hvert felt lagres med en robust selektor + kjennetegn og hvilken frame
 *     det hører til.
 *   - Lim inn: fyller de 4 feltene med delene fra FastlegeKI. Hver frame fyller
 *     bare sine egne felt.
 *
 * Automatisk gjenkjenning (standard): journalfeltene finnes ut fra PasientSky
 * sine feltetiketter («Anamnese», «Kliniske funn», «Vurdering»,
 * «Behandlingsplan»), matchet mot overskriftene i notatet (navn, synonymer,
 * ellers samme rekkefølge). Manuell kobling er reserve og overstyrer: et
 * manuelt koblet felt fylles først, og etiketten derfra brukes også når
 * framen har fått ny adresse. Hver frame som fyller noe, melder fra via
 * chrome.storage («fillReport»), og toppvinduet viser én samlet bekreftelse.
 *
 * UI (panel nede til venstre) vises kun i toppvinduet. Selve klikk-fangsten og
 * fyllingen skjer i alle frames, slik at felter inne i iframes også treffes.
 * Koordinering går via chrome.storage (delt på tvers av frames). */
(function () {
  "use strict";
  const F = window.FLK;
  if (!F) return;
  const isTop = window.top === window.self;

  /* ---------------- lær-felt-modus (alle frames) ---------------- */
  // Cache av lærtilstanden så vi slipper en storage-lesning ved hvert klikk.
  let learnStateCache = { active: false, index: 0 };
  F.get("learnState").then((r) => { learnStateCache = r.learnState || learnStateCache; });

  async function getLearnState() {
    const { learnState } = await F.get("learnState");
    return learnState || { active: false, index: 0 };
  }

  document.addEventListener(
    "click",
    async function (e) {
      if (!learnStateCache.active) return; // rask sjekk; ingen storage-lesning
      const st = await getLearnState();
      if (!st.active) return;
      const el = F.editableFrom(e.target);
      if (!el) return;

      e.preventDefault();
      e.stopPropagation();

      const entry = {
        key: F.frameKey(),
        frameUrl: location.href,
        selector: F.cssPath(el),
        attrs: F.captureAttrs(el)
      };

      const map = await F.getFieldMap();
      map[st.index] = entry;

      const next = st.index + 1;
      const stillActive = next < 4;
      await F.set({
        fieldMap: map,
        learnState: { active: stillActive, index: stillActive ? next : 0 }
      });

      F.toast(
        stillActive
          ? "Felt " + (st.index + 1) + " koblet. Klikk på felt " + (next + 1) + "."
          : "Alle 4 felt er koblet! ✔",
        "ok"
      );
    },
    true // capture-fase: fanger klikket før PasientSky sin egen logikk
  );

  /* ---------------- lim inn (alle frames) ---------------- */
  // Sist fokuserte skrivefelt: avgjør hvilket notat som fylles hvis flere er åpne.
  let lastFocused = null;
  document.addEventListener("focusin", (e) => {
    const el = F.editableFrom(e.target);
    if (el) lastFocused = el;
  }, true);

  const labelOf = (entry) => (entry && entry.attrs && (entry.attrs.labelText || entry.attrs.nearText)) || "";

  async function doFill(trigger) {
    const transfer = await F.getTransfer();
    if (!transfer || !transfer.parts) {
      if (isTop) notify("Ingen tekst klar. Trykk «Overfør tekst» i FastlegeKI først.", "error");
      return;
    }
    const settings = await F.getSettings();
    const map = await F.getFieldMap();
    const myKey = F.frameKey();
    const parts = transfer.parts;
    const headings = settings.headings || [];
    const used = new Set();
    const filled = [];   // { i, label }
    const pending = [];  // deler med tekst som ikke er fylt ennå

    // 1) manuelle koblinger som hører til denne framen
    parts.forEach((part, i) => {
      if (!part || !part.trim()) return; // ikke overskriv med tom tekst
      const entry = map[i];
      if (entry && entry.selector && F.sameFrame(entry.key)) {
        const el = F.findElement(entry);
        if (el && !used.has(el)) { // unngå dobbel-fylling
          used.add(el);
          F.fillField(el, part);
          filled.push({ i, label: labelOf(entry) });
          return;
        }
      }
      pending.push(i);
    });

    // 2) automatisk gjenkjenning ut fra feltetikettene
    let ambiguous = false;
    let journalHere = false;
    if (settings.autoFields !== false && pending.length) {
      const specs = parts.map(() => null);
      for (const i of pending) {
        const entry = map[i];
        const manual = F.normName(labelOf(entry));
        const head = F.normName(headings[i]);
        if (entry && entry.selector) {
          // Manuelt koblet til et felt i en annen frame: fyll her bare hvis
          // samme etikett finnes her (framen kan ha fått ny adresse).
          if (!F.sameFrame(entry.key)) {
            if (manual) specs[i] = { names: [manual], positional: false };
          } else {
            specs[i] = { names: [manual, head].filter(Boolean), positional: false };
          }
        } else {
          specs[i] = { names: head ? [head] : [], positional: true };
        }
      }
      const known = [];
      specs.forEach((sp) => { if (sp) known.push.apply(known, sp.names); });
      const det = F.findJournalFields(known, lastFocused);
      ambiguous = det.ambiguous;
      journalHere = det.fields.length > 0;
      for (const a of F.assignJournalFields(det.fields, specs, headings.length, used)) {
        used.add(a.field.el);
        F.fillField(a.field.el, parts[a.i]);
        filled.push({ i: a.i, label: a.field.label });
      }
    }

    if (filled.length || journalHere || ambiguous) {
      F.set({ fillReport: { trigger, frame: myKey, filled, ambiguous, n: Math.random() } });
    }
  }

  /* ---------------- samlet tilbakemelding (kun toppvindu) ----------------
   * Framene fyller hver for seg og melder fra. Toppvinduet samler meldingene
   * i 1,5 s og viser én toast. Er fanen i bakgrunnen (du står i FastlegeKI),
   * vises den når du bytter til PasientSky. */
  let fillSession = null;
  let lastFillFailed = false;
  let pendingToast = null;

  function notify(msg, kind) {
    if (!document.hidden) { F.toast(msg, kind); return; }
    pendingToast = { msg, kind };
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && pendingToast) {
      const t = pendingToast;
      pendingToast = null;
      setTimeout(() => F.toast(t.msg, t.kind), 150);
    }
  });

  function startFillSession(trigger) {
    if (!isTop) return;
    if (fillSession) clearTimeout(fillSession.timer);
    fillSession = { trigger, filled: new Map(), ambiguous: false };
    fillSession.timer = setTimeout(finishFillSession, 1500);
  }

  function onFillReport(r) {
    if (!isTop || !fillSession || !r || r.trigger !== fillSession.trigger) return;
    (r.filled || []).forEach((f) => { if (!fillSession.filled.has(f.i)) fillSession.filled.set(f.i, f.label); });
    if (r.ambiguous) fillSession.ambiguous = true;
  }

  async function finishFillSession() {
    const s = fillSession;
    fillSession = null;
    if (!s) return;
    const transfer = await F.getTransfer();
    if (!transfer || !transfer.parts) return; // allerede meldt «Ingen tekst klar»
    const settings = await F.getSettings();
    const withText = transfer.parts.map((p, i) => (p && p.trim() ? i : -1)).filter((i) => i >= 0);
    const missing = withText.filter((i) => !s.filled.has(i));
    const partName = (i) => (settings.headings && settings.headings[i]) || "del " + (i + 1);

    if (s.filled.size === 0) {
      lastFillFailed = true;
      updatePanel();
      notify(s.ambiguous
        ? "Flere journalnotater er åpne. Klikk i notatet som skal fylles, og velg «Lim inn tekst» i utvidelsens meny."
        : "Fant ikke journalfeltene. Åpne journalnotatet og velg «Lim inn tekst» i utvidelsens meny, eller koble feltene manuelt.",
        "error");
      return;
    }
    lastFillFailed = false;
    updatePanel();
    const names = Array.from(s.filled.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([i, label]) => partName(i) + " → " + (label || "felt " + (i + 1)));
    let msg = "Limte inn " + s.filled.size + " felt: " + names.join(", ") + ".";
    if (missing.length) msg += " Fant ikke felt for: " + missing.map(partName).join(", ") + ".";
    notify(msg, missing.length ? "error" : "ok");
    F.set({ lastFill: { at: Date.now(), filled: Array.from(s.filled.entries()), missing } });
  }

  // Start en utfylling: toppvinduet åpner en samleøkt før egen utfylling.
  function runFill(trigger) {
    if (isTop) startFillSession(trigger);
    doFill(trigger);
  }

  /* ---------------- reager på storage-endringer ---------------- */
  // Nøkler kan komme fra både local (learnState, fillTrigger, transfer,
  // fillReport) og sync (fieldMap, settings – deles mellom maskiner);
  // nøkkelnavn er unike på tvers.
  F.onChanged((changes, _area) => {
    if (changes.learnState) learnStateCache = changes.learnState.newValue || { active: false, index: 0 };
    if (changes.fillTrigger && changes.fillTrigger.newValue) runFill(changes.fillTrigger.newValue);
    if (changes.fillReport) onFillReport(changes.fillReport.newValue);
    if (isTop && (changes.learnState || changes.fieldMap || changes.transfer || changes.settings)) updatePanel();
  });

  /* ---------------- panel (kun toppvindu) ---------------- */
  let panel = null;

  async function updatePanel() {
    if (!isTop || !panel) return;
    const st = await getLearnState();
    const map = await F.getFieldMap();
    const transfer = await F.getTransfer();
    const settings = await F.getSettings();
    const auto = settings.autoFields !== false;
    const mapped = map.filter((m) => m && m.selector).length;

    const learnBtn = panel.querySelector("#flk-learn");
    const statusEl = panel.querySelector("#flk-status");

    if (st.active) {
      learnBtn.textContent = "Avbryt kobling (felt " + (st.index + 1) + "/4)";
      learnBtn.classList.add("flk-active");
    } else if (auto) {
      learnBtn.textContent = "Koble felt manuelt";
      learnBtn.classList.remove("flk-active");
    } else {
      learnBtn.textContent = mapped >= 4 ? "Koble felt på nytt" : "Koble felt (" + mapped + "/4)";
      learnBtn.classList.remove("flk-active");
    }

    if (auto) {
      statusEl.textContent =
        (lastFillFailed ? "Fant ikke journalfeltene automatisk. " : "Journalfeltene finnes automatisk. ") +
        (transfer ? "Tekst klar." : "Ingen tekst.");
    } else {
      statusEl.textContent =
        (mapped >= 4 ? "Felter koblet. " : "Mangler kobling (" + mapped + "/4). ") +
        (transfer ? "Tekst klar." : "Ingen tekst.");
    }

    // Automatisk: boksen vises bare under kobling eller når utfyllingen ikke
    // fant feltene. Manuelt: vises til alle 4 felt er koblet.
    const shouldShow = st.active || (auto ? lastFillFailed : mapped < 4);
    panel.style.display = shouldShow ? "" : "none";
  }

  async function toggleLearn() {
    const st = await getLearnState();
    if (st.active) {
      await F.set({ learnState: { active: false, index: 0 } });
      F.toast("Feltkobling avbrutt.", "");
    } else {
      await F.set({ fieldMap: [], learnState: { active: true, index: 0 } });
      F.toast("Klikk på felt 1 i journalen.", "ok");
    }
  }

  function mountPanel() {
    if (!isTop || panel || !document.body) return;
    panel = document.createElement("div");
    panel.id = "flk-panel";
    panel.className = "flk-panel";
    panel.style.display = "none"; // updatePanel avgjør
    panel.innerHTML =
      '<button id="flk-panel-close" type="button" class="flk-panel-close" title="Skjul">×</button>' +
      '<div class="flk-panel-title">FastlegeKI → PasientSky</div>' +
      '<div id="flk-status" class="flk-panel-status">…</div>' +
      '<button id="flk-learn" type="button" class="flk-btn">Koble felt</button>';
    document.body.appendChild(panel);
    panel.querySelector("#flk-learn").addEventListener("click", toggleLearn);
    panel.querySelector("#flk-panel-close").addEventListener("click", async () => {
      lastFillFailed = false;
      const st = await getLearnState();
      if (st.active) await F.set({ learnState: { active: false, index: 0 } });
      panel.style.display = "none";
    });
    updatePanel();
  }

  /* ---------------- popup-meldinger ---------------- */
  try {
    if (chrome && chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
        if (!msg) return false;
        if (msg.action === "startLearn") { if (isTop) toggleLearn(); sendResponse({ ok: true }); }
        // Meldingen går til alle frames i fanen; samme trigger-id i alle.
        else if (msg.action === "fill") { runFill(msg.trigger || Date.now()); sendResponse({ ok: true }); }
        return false;
      });
    }
  } catch (e) {}

  if (isTop) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", mountPanel);
    } else {
      mountPanel();
    }
    setInterval(mountPanel, 2500); // SPA-robusthet
  }
})();
