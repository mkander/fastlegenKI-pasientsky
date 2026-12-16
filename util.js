/* util.js — felles hjelpefunksjoner for kilde (FastlegeKI) og mål (PasientSky).
 * Kjøres FØR source.js / destination.js i samme isolerte content-script-verden,
 * og eksponerer alt under window.FLK. */
(function () {
  "use strict";
  if (window.FLK) return; // unngå dobbel-injeksjon (PasientSky har mange frames)
  console.log("[FLK] util.js v19 lastet i", location.href);

  const DEFAULTS = {
    headings: ["OVERSKRIFT1", "OVERSKRIFT2", "OVERSKRIFT3", "OVERSKRIFT4"],
    includeHeading: false,
    sourceField: "#responseBox",
    copyButton: "#copyBtn",
    autoFields: true,    // finn journalfeltene automatisk (manuell kobling er reserve)
    autoMsgFields: true, // finn meldingsfeltene automatisk (manuell kobling går foran)
    senderName: "",      // avsender: navnet i hilsenen («Hilsen <navn>»)
    senderOffice: ""     // legekontor: andre linje i hilsenen
  };

  /* ---------- storage (promise-wrappere) ----------
     To lagringsområder:
       - chrome.storage.sync: konfigurasjon som skal følge Chrome-profilen på
         tvers av maskiner (innstillinger, API-oppsett, felt-/dialogkoblinger,
         hotstrings "hs.*", hurtigknapper "qb.*", domeneliste).
       - chrome.storage.local: runtime-koordinering som IKKE skal synces
         (overført tekst, lær-tilstand, fylle-triggere, frame-handshakes) —
         ellers ville et klikk på én maskin trigge handlinger på en annen,
         og sync-kvotene ville sprenges av hyppige skriv.
     get/set/remove ruter automatisk per nøkkel.
     Defensive: noen PasientSky-iframes er sandboxed/opaque-origin der
     content-scriptet kjører, men chrome.storage-API-et ikke finnes. Da
     resolver vi tomt i stedet for å kaste. */
  const SYNC_KEYS = ["settings", "ai", "fieldMap", "dialogMap", "outgoingMap", "hnOutMap", "hnReplyMap", "hnRxMap", "hsDomains"];
  const SYNC_PREFIXES = ["hs.", "qb."];
  function isSyncKey(k) {
    if (SYNC_KEYS.indexOf(k) !== -1) return true;
    for (let i = 0; i < SYNC_PREFIXES.length; i++) {
      if (k.indexOf(SYNC_PREFIXES[i]) === 0) return true;
    }
    return false;
  }
  function areaOk(name) {
    try { return !!(chrome && chrome.storage && chrome.storage[name]); }
    catch (e) { return false; }
  }
  function areaGet(name, keys) {
    return new Promise((res) => {
      if (!areaOk(name)) return res({});
      try {
        chrome.storage[name].get(keys, (r) => {
          const err = chrome.runtime && chrome.runtime.lastError;
          res(err ? {} : (r || {}));
        });
      } catch (e) { res({}); }
    });
  }
  function areaSet(name, obj) {
    return new Promise((res) => {
      if (!areaOk(name)) return res();
      try {
        chrome.storage[name].set(obj, () => {
          void (chrome.runtime && chrome.runtime.lastError);
          res();
        });
      } catch (e) { res(); }
    });
  }
  function areaRemove(name, keys) {
    return new Promise((res) => {
      if (!areaOk(name)) return res();
      try {
        chrome.storage[name].remove(keys, () => {
          void (chrome.runtime && chrome.runtime.lastError);
          res();
        });
      } catch (e) { res(); }
    });
  }
  function get(keys) {
    const list = Array.isArray(keys) ? keys : [keys];
    const syncKeys = list.filter(isSyncKey);
    const localKeys = list.filter((k) => !isSyncKey(k));
    return Promise.all([
      syncKeys.length ? areaGet("sync", syncKeys) : {},
      localKeys.length ? areaGet("local", localKeys) : {}
    ]).then(([s, l]) => Object.assign({}, s, l));
  }
  function set(obj) {
    const syncObj = {};
    const localObj = {};
    let hasSync = false;
    let hasLocal = false;
    for (const k of Object.keys(obj)) {
      if (isSyncKey(k)) { syncObj[k] = obj[k]; hasSync = true; }
      else { localObj[k] = obj[k]; hasLocal = true; }
    }
    return Promise.all([
      hasSync ? areaSet("sync", syncObj) : null,
      hasLocal ? areaSet("local", localObj) : null
    ]);
  }
  function remove(keys) {
    const list = Array.isArray(keys) ? keys : [keys];
    const syncKeys = list.filter(isSyncKey);
    const localKeys = list.filter((k) => !isSyncKey(k));
    return Promise.all([
      syncKeys.length ? areaRemove("sync", syncKeys) : null,
      localKeys.length ? areaRemove("local", localKeys) : null
    ]);
  }
  // Alle nøkler i sync-området som starter med et prefiks (f.eks. "hs.", "qb.")
  function getPrefixed(prefix) {
    return areaGet("sync", null).then((all) => {
      const out = {};
      for (const k of Object.keys(all || {})) {
        if (k.indexOf(prefix) === 0) out[k] = all[k];
      }
      return out;
    });
  }
  // Lytter på begge områdene; nøkkelnavnene er unike på tvers, så mottaker
  // kan sjekke på nøkkel uten å bry seg om area.
  function onChanged(cb) {
    try {
      if (chrome && chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener(cb);
      }
    } catch (e) {}
  }
  async function getSettings() {
    const { settings } = await get("settings");
    return Object.assign({}, DEFAULTS, settings || {});
  }
  async function getFieldMap() {
    const { fieldMap } = await get("fieldMap");
    return Array.isArray(fieldMap) ? fieldMap : [];
  }
  // Overført journaltekst er helseopplysninger: den ligger bare i nettleserens
  // lokale lagring, og bare en kort stund. Eldre tekst slettes ved neste
  // oppslag (og ved oppstart av Chrome, se background.js).
  const TRANSFER_TTL_MS = 60 * 60 * 1000;
  async function getTransfer() {
    const { transfer } = await get("transfer");
    if (!transfer) return null;
    if (!transfer.ts || Date.now() - transfer.ts > TRANSFER_TTL_MS) {
      await remove("transfer");
      return null;
    }
    return transfer;
  }

  /* ---------- tekstdeling på overskrifter ---------- */

  // Normaliser en linje for sammenligning med en overskrift:
  // fjern markdown-pynt (#, *, _, -), mellomrom og avsluttende kolon, og gjør liten.
  function normHeading(s) {
    return String(s || "")
      .replace(/^[\s#*_>\-]+/, "")
      .replace(/[\s:*_]+$/, "")
      .trim()
      .toLowerCase();
  }

  // Deler tekst i N deler (én pr. overskrift). Returnerer array med samme
  // lengde og rekkefølge som `headings` — del i ligger på indeks i.
  // Innhold som matcher overskrift k legges i resultat[k], uavhengig av
  // rekkefølgen overskriftene faktisk står i teksten.
  function splitByHeadings(text, headings, includeHeading) {
    const heads = (headings || [])
      .map((h, i) => ({ i, raw: h, norm: normHeading(h) }))
      .filter((h) => h.norm.length > 0);

    const result = new Array((headings || []).length).fill("");
    if (!text || heads.length === 0) return result;

    const lines = String(text).split(/\r?\n/);
    let current = -1; // indeks i `headings` for aktiv seksjon
    const buf = {};

    for (const line of lines) {
      const n = normHeading(line);
      const match = n ? heads.find((h) => h.norm === n) : null;
      if (match) {
        current = match.i;
        if (!buf[current]) buf[current] = [];
        if (includeHeading) buf[current].push(line.trim());
        continue;
      }
      if (current >= 0) {
        if (!buf[current]) buf[current] = [];
        buf[current].push(line);
      }
    }

    for (const k of Object.keys(buf)) {
      result[k] = buf[k].join("\n").replace(/^\n+/, "").replace(/\s+$/, "");
    }
    return result;
  }

  /* ---------- felt-gjenkjenning (mål) ---------- */
  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === "TEXTAREA") return true;
    if (tag === "INPUT") {
      // el.type, ikke attributtet: ugyldige verdier (f.eks. PasientSky sitt
      // type="input") tolkes av nettleseren som "text".
      const t = (el.type || "text").toLowerCase();
      return ["text", "search", "email", "url", "tel", "number"].includes(t);
    }
    if (el.isContentEditable) return true;
    return false;
  }

  // Klikk treffer ofte et barn inne i et contenteditable-felt — klatre oppover.
  function editableFrom(el) {
    let n = el;
    while (n && n.nodeType === 1 && n !== document.documentElement) {
      if (isEditable(n)) return n;
      n = n.parentElement;
    }
    return null;
  }

  /* ---------- robuste selektorer ---------- */
  function cssEsc(s) {
    return window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/[^\w-]/g, "\\$&");
  }
  // Heuristikk: er id-en sannsynligvis autogenerert/ustabil?
  function looksRandom(id) {
    if (!id) return true;
    if (id.length > 50) return true;
    if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i.test(id)) return true; // uuid
    if (/:r[0-9a-z]+:/i.test(id)) return true;                        // React useId
    if (/\d{5,}/.test(id)) return true;                               // lange tallrekker
    if (/^[a-z]+-[a-z0-9]{6,}$/i.test(id) && /\d/.test(id)) return true;
    return false;
  }

  // Er et klassenavn sannsynligvis stabilt (designsystem/semantisk), ikke en
  // autogenerert hash (css-modules, emotion/styled, utility med tall)?
  function isStableClass(c) {
    if (!c || c.length > 40) return false;
    if (!/^[a-zA-Z][\w-]*$/.test(c)) return false;
    if (/^css-[a-z0-9]{4,}$/i.test(c)) return false;       // emotion/styled
    if (/^[a-z]+-[a-z0-9]{5,}$/i.test(c) && /\d/.test(c)) return false; // hash-aktig
    if (/[a-z]{2,}[0-9]{2,}[a-z]/i.test(c)) return false;  // blandet hash
    if (/^(ng|jss|sc)-?\d/i.test(c)) return false;
    return true;
  }
  function stableClasses(el) {
    return Array.from(el.classList || []).filter(isStableClass);
  }
  function dataAttrs(el) {
    const out = {};
    for (const attr of el.attributes) {
      if (/^data-(testid|test|cy|qa|field|name|key|id|type|role|automation)$/i.test(attr.name)) {
        out[attr.name] = attr.value;
      }
    }
    return out;
  }
  function uniqueMatch(sel, target) {
    try {
      const list = document.querySelectorAll(sel);
      return list.length === 1 && (!target || list[0] === target);
    } catch (e) { return false; }
  }

  // Bygg ett selektor-segment for et element: tag + stabile klasser/data-attr,
  // med :nth-of-type kun når det trengs for å skille fra søsken.
  function segFor(el) {
    const tag = el.tagName.toLowerCase();
    let seg = tag;
    const classes = stableClasses(el);
    if (classes.length) seg += "." + classes.map(cssEsc).join(".");
    const data = dataAttrs(el);
    for (const k of Object.keys(data)) seg += "[" + k + '="' + cssEscAttr(data[k]) + '"]';

    const parent = el.parentElement;
    if (parent) {
      // teller søsken som matcher dette segmentet (uten nth) for å avgjøre behov
      let matches;
      try { matches = Array.from(parent.children).filter((c) => c.matches(seg)); }
      catch (e) { matches = Array.from(parent.children).filter((c) => c.tagName === el.tagName); }
      if (matches.length > 1) {
        const sameTag = Array.from(parent.children).filter((c) => c.tagName === el.tagName);
        seg += ":nth-of-type(" + (sameTag.indexOf(el) + 1) + ")";
      }
    }
    return seg;
  }

  // Robust selektor: korteste unike suffiks, forankret på nærmeste stabile
  // forelder (id / stabil klasse / data-attr). Faller tilbake til full sti.
  function cssPath(el) {
    if (el.id && !looksRandom(el.id)) {
      const sel = "#" + cssEsc(el.id);
      if (uniqueMatch(sel, el)) return sel;
    }
    const segs = [];
    let n = el;
    while (n && n.nodeType === 1 && n !== document.documentElement) {
      if (n.id && !looksRandom(n.id)) {
        segs.unshift("#" + cssEsc(n.id));
        const cand = segs.join(" > ");
        if (uniqueMatch(cand, el)) return cand;
        // id var ikke nok alene – fortsett oppover for kontekst
      } else {
        segs.unshift(segFor(n));
        const cand = segs.join(" > ");
        // Stopp så snart suffikset entydig peker på målet (forankring).
        if (uniqueMatch(cand, el)) return cand;
      }
      n = n.parentElement;
    }
    return segs.join(" > ");
  }

  // Rens og valider en kort tekst (label/overskrift).
  function cleanText(s) {
    s = (s || "").replace(/\s+/g, " ").trim();
    return s.length > 0 && s.length <= 80 ? s : "";
  }
  function labelish(node) {
    if (!node || node.nodeType !== 1) return "";
    const tag = node.tagName;
    if (/^H[1-6]$/.test(tag) || tag === "LABEL" || tag === "LEGEND") return cleanText(node.textContent);
    if (node.getAttribute && (node.getAttribute("role") === "heading")) return cleanText(node.textContent);
    // div/span med en klasse som inneholder "label" (f.eks. PasientSky .SOAP-field-label)
    const cls = (node.getAttribute && node.getAttribute("class")) || "";
    if (/(^|[\s_-])[a-z-]*label([\s_-]|$)/i.test(cls)) return cleanText(node.textContent);
    return "";
  }
  // CSS-selektor som dekker overskrifts-/etikett-elementer (inkl. klasse *label*).
  const LABEL_SELECTOR = 'h1,h2,h3,h4,h5,h6,label,legend,[role=heading],[class*="label" i]';
  // Nærmeste synlige overskrift/label "over" feltet – best mulig stabilt anker.
  function nearbyLabel(el) {
    let n = el, depth = 0;
    while (n && depth < 12) {
      let sib = n.previousElementSibling;
      while (sib) {
        const direct = labelish(sib);
        if (direct) return direct;
        const inner = sib.querySelector && sib.querySelector(LABEL_SELECTOR);
        if (inner) { const t = cleanText(inner.textContent); if (t) return t; }
        sib = sib.previousElementSibling;
      }
      n = n.parentElement;
      depth++;
    }
    return "";
  }

  // Tilleggs-kjennetegn vi kan bruke for å gjenfinne feltet hvis selektoren svikter.
  function captureAttrs(el) {
    const a = {
      tag: el.tagName.toLowerCase(),
      id: el.id || "",
      name: el.getAttribute("name") || "",
      placeholder: el.getAttribute("placeholder") || "",
      ariaLabel: el.getAttribute("aria-label") || "",
      contentEditable: el.isContentEditable
    };
    // labelledby / nærliggende <label>
    const lblId = el.getAttribute("aria-labelledby");
    if (lblId) {
      const lbl = document.getElementById(lblId);
      if (lbl) a.labelText = (lbl.textContent || "").trim();
    }
    if (!a.labelText && el.id) {
      const lbl = document.querySelector('label[for="' + cssEsc(el.id) + '"]');
      if (lbl) a.labelText = (lbl.textContent || "").trim();
    }
    // data-* som ofte er stabile i test-/komponentrammeverk
    a.data = dataAttrs(el);
    // stabile klasser på selve feltet
    a.classes = stableClasses(el);
    // nærmeste synlige overskrift/label – ofte det mest stabile holdepunktet
    if (!a.labelText) a.labelText = nearbyLabel(el);
    a.nearText = nearbyLabel(el);
    return a;
  }

  // Finn nærmeste redigerbare element i tilknytning til et label/overskrift-element.
  function editableNear(labelEl, accept) {
    const ok = (c) => isEditable(c) && (!accept || accept(c));
    // 1) eksplisitt for-kobling
    const forId = labelEl.getAttribute && labelEl.getAttribute("for");
    if (forId) {
      const t = document.getElementById(forId);
      if (t && ok(t)) return t;
    }
    // 2) redigerbart inni samme blokk, ellers klatre oppover og søk etterfølgende.
    // Kun felt som står ETTER etiketten: et felt over (f.eks. pasientsøk over
    // «Emne») hører til en annen etikett.
    let scope = labelEl, depth = 0;
    while (scope && depth < 6) {
      const cands = scope.querySelectorAll ? scope.querySelectorAll('input,textarea,[contenteditable=""],[contenteditable="true"]') : [];
      for (const cand of cands) {
        if (ok(cand) && (labelEl.compareDocumentPosition(cand) & Node.DOCUMENT_POSITION_FOLLOWING)) return cand;
      }
      scope = scope.parentElement;
      depth++;
    }
    return null;
  }

  // Finn feltet via etikett-/overskrifts-teksten ved siden av det. Dette er det
  // mest robuste signalet for editorer uten stabil id/name (f.eks. PasientSky
  // sine Draft.js-felt med .SOAP-field-label «Anamnese», «Vurdering» osv.).
  function findByLabelText(text, accept) {
    if (!text) return null;
    const labels = Array.from(document.querySelectorAll(LABEL_SELECTOR));
    const matches = labels.filter((l) => cleanText(l.textContent) === text);
    for (const lbl of matches) {
      const el = editableNear(lbl, accept);
      if (el) return el;
    }
    return null;
  }

  // Forsøk å gjenfinne et felt fra et lagret oppslag.
  // Rekkefølge: stabile attributter → etikett-tekst (semantisk) → posisjons-
  // basert selektor (siste utvei) → klasse. Kun ENTYDIGE treff godtas, slik at
  // et flertydig treff (f.eks. delt contenteditable-klasse) ikke fyller feil felt.
  function findElement(entry) {
    const attrs = entry.attrs || {};
    const attrSelectors = [];
    for (const k of Object.keys(attrs.data || {})) {
      attrSelectors.push("[" + k + '="' + cssEscAttr(attrs.data[k]) + '"]');
    }
    if (attrs.name) attrSelectors.push('[name="' + cssEscAttr(attrs.name) + '"]');
    if (attrs.id && !looksRandom(attrs.id)) attrSelectors.push("#" + cssEsc(attrs.id));
    if (attrs.ariaLabel) attrSelectors.push('[aria-label="' + cssEscAttr(attrs.ariaLabel) + '"]');
    if (attrs.placeholder) attrSelectors.push('[placeholder="' + cssEscAttr(attrs.placeholder) + '"]');

    const uniq = (sel) => {
      try {
        const f = Array.from(document.querySelectorAll(sel)).filter(isEditable);
        return f.length === 1 ? f[0] : null;
      } catch (e) { return null; }
    };

    // 1) stabile attributter
    for (const sel of attrSelectors) { const el = uniq(sel); if (el) return el; }
    // 2) etikett-/overskrifts-tekst ved siden av feltet (mest robust her)
    // Felt uten egen etikett (f.eks. meldingsfeltet rett under «Emne» i
    // eKontakt) arver nabofeltets etikett – krev derfor samme type og klasse.
    const sameKind = (c) => (!attrs.tag || c.tagName.toLowerCase() === attrs.tag) &&
      (!attrs.classes || !attrs.classes.length || attrs.classes.some((k) => c.classList.contains(k)));
    const byLabel = findByLabelText(attrs.labelText || attrs.nearText, sameKind);
    if (byLabel) return byLabel;
    // 3) posisjonsbasert selektor (siste utvei)
    if (entry.selector) { const el = uniq(entry.selector); if (el) return el; }
    // 4) klassekombinasjon (kun hvis entydig)
    if (attrs.classes && attrs.classes.length) {
      const el = uniq(attrs.tag + "." + attrs.classes.map(cssEsc).join("."));
      if (el) return el;
    }
    return null;
  }
  function cssEscAttr(s) {
    return String(s).replace(/(["\\])/g, "\\$1");
  }

  /* ---------- automatisk gjenkjenning av journalfelt (PasientSky) ----------
     Journalnotatet i PasientSky har én etikett per felt (.SOAP-field-label:
     «Anamnese», «Kliniske funn», «Vurdering», «Behandlingsplan») fulgt av et
     Draft.js-felt. Feltene kan derfor finnes uten at brukeren kobler dem:
     hver etikett pares med første skrivbare felt etter den (og før neste
     etikett), og overskriftene i notatet matches mot etikettene. */
  const JOURNAL_LABEL_SELECTOR = '[class*="SOAP-field-label" i]';

  // Synonymer: overskrift i FastlegeKI-notatet ↔ etikett i PasientSky.
  // Én gruppe per journalfelt, i feltrekkefølge.
  const JOURNAL_SYNONYMS = [
    ["anamnese", "sykehistorie", "subjektivt", "subjektiv", "s", "kontaktårsak",
      "årsak til kontakt", "problemstilling", "bakgrunn"],
    ["kliniske funn", "klinisk funn", "funn", "us", "undersøkelse",
      "klinisk undersøkelse", "objektivt", "objektiv", "o", "status",
      "status presens", "status praesens", "klinisk status"],
    ["vurdering", "a", "diagnose", "diagnoser", "konklusjon", "vurdering og diagnose"],
    ["behandlingsplan", "plan", "p", "tiltak", "videre plan", "behandling",
      "oppfølging", "plan og tiltak", "tiltak og plan", "videre oppfølging"]
  ];

  // Normaliser et feltnavn: små bokstaver, uten markdown, kolon og tegnsetting.
  function normName(s) {
    return normHeading(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }
  function synonymGroup(name) {
    for (let g = 0; g < JOURNAL_SYNONYMS.length; g++) {
      if (JOURNAL_SYNONYMS[g].indexOf(name) !== -1) return g;
    }
    return -1;
  }
  // Hvor godt passer et navn (overskrift) til en etikett? 0 = ikke.
  function nameScore(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 4;
    const ga = synonymGroup(a);
    if (ga !== -1 && ga === synonymGroup(b)) return 3;
    // ord for ord (f.eks. «Funn ved undersøkelse» ↔ «Kliniske funn»)
    const wa = a.split(" ").filter((w) => w.length >= 2);
    const wb = b.split(" ").filter((w) => w.length >= 2);
    for (const x of wa) {
      const gx = synonymGroup(x);
      if (gx === -1) continue;
      for (const y of wb) if (synonymGroup(y) === gx) return 2;
      if (synonymGroup(b) === gx) return 2;
    }
    for (const y of wb) { const gy = synonymGroup(y); if (gy !== -1 && gy === ga) return 2; }
    // delstreng (f.eks. «plan» ⊂ «behandlingsplan»), minst 4 tegn
    for (const x of wa) if (x.length >= 4 && b.indexOf(x) !== -1) return 1;
    for (const y of wb) if (y.length >= 4 && a.indexOf(y) !== -1) return 1;
    return 0;
  }

  function isVisible(el) {
    try {
      if (!el.getClientRects().length) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== "hidden" && cs.display !== "none";
    } catch (e) { return false; }
  }
  function isOwnUi(el) {
    return !!(el.closest && el.closest('[id^="flk-"],[class*="flk-"]'));
  }
  // Øverste redigerbare element (ikke barn inne i et contenteditable-felt).
  function editorRoots() {
    const out = [];
    for (const el of document.querySelectorAll('textarea,input,[contenteditable]:not([contenteditable="false"])')) {
      if (!isEditable(el) || el.readOnly || el.disabled) continue;
      if (el.isContentEditable && el.parentElement && el.parentElement.isContentEditable) continue;
      if (isOwnUi(el) || !isVisible(el)) continue;
      out.push(el);
    }
    return out;
  }
  const isMultiline = (el) => el.tagName === "TEXTAREA" || el.isContentEditable;
  const before = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  // Finn journalfeltene i denne framen.
  // knownNames: normaliserte navn som også godtas som etikett når PasientSky
  // sin SOAP-klasse ikke finnes (svak gjenkjenning, kun flerlinjefelt).
  // Returnerer { fields: [{ el, label, name, strong }], ambiguous }.
  function findJournalFields(knownNames, focusEl) {
    // innerste etikett-element (wrapper og tekst-span kan begge matche)
    const innermost = (list) => list.filter((l) => !list.some((o) => o !== l && l.contains(o)));
    let strong = true;
    let labels = innermost(Array.from(document.querySelectorAll(JOURNAL_LABEL_SELECTOR)))
      .filter((l) => isVisible(l) && cleanText(l.textContent));
    if (!labels.length) {
      strong = false;
      const known = new Set(knownNames || []);
      for (const g of JOURNAL_SYNONYMS) for (const n of g) if (n.length > 1) known.add(n);
      labels = innermost(Array.from(document.querySelectorAll(LABEL_SELECTOR)))
        .filter((l) => !isOwnUi(l) && isVisible(l) && known.has(normName(l.textContent)));
    }
    if (!labels.length) return { fields: [], ambiguous: false };

    // par hver etikett med første felt etter den og før neste etikett;
    // flerlinjefelt (journal-editoren) foretrekkes framfor enlinjefelt.
    const roots = editorRoots();
    const fields = [];
    labels.forEach((lbl, k) => {
      const next = labels[k + 1];
      const between = roots.filter((r) => before(lbl, r) && (!next || before(r, next)) && !r.contains(lbl));
      const el = between.find(isMultiline) || (strong ? between[0] : null);
      if (el) {
        const label = cleanText(lbl.textContent);
        fields.push({ el, label, name: normName(label), strong });
      }
    });

    // Flere notater åpne i samme frame? Del i grupper der et navn gjentas,
    // og velg gruppen der markøren sist sto. Ellers: ikke gjett.
    const groups = [];
    let cur = null;
    for (const f of fields) {
      if (!cur || cur.some((x) => x.name === f.name)) { cur = []; groups.push(cur); }
      cur.push(f);
    }
    if (groups.length <= 1) return { fields, ambiguous: false };
    const hit = focusEl && groups.find((g) => g.some((f) => f.el === focusEl || f.el.contains(focusEl)));
    return hit ? { fields: hit, ambiguous: false } : { fields: [], ambiguous: true };
  }

  // Fordel delene på feltene.
  // specs[i] = null (hopp over) eller { names: [normaliserte navn],
  //   positional: bool } — names[0] har forrang (f.eks. manuelt koblet etikett).
  // nHeadings: antall overskrifter; brukes til rekkefølge-reserven.
  // Returnerer [{ i, field }].
  // taken: felt (elementer) som allerede er fylt på annen måte.
  function assignJournalFields(fields, specs, nHeadings, taken) {
    const pairs = [];
    specs.forEach((spec, i) => {
      if (!spec) return;
      fields.forEach((f, c) => {
        let best = 0;
        spec.names.forEach((n, ni) => {
          const s = nameScore(n, f.name);
          if (s > 0) best = Math.max(best, s + (ni === 0 && spec.names.length > 1 ? 0.5 : 0));
        });
        if (best > 0) pairs.push({ i, c, s: best });
      });
    });
    pairs.sort((a, b) => b.s - a.s || a.i - b.i || a.c - b.c);
    const partUsed = new Set();
    const fieldUsed = new Set();
    fields.forEach((f, c) => { if (taken && taken.has(f.el)) fieldUsed.add(c); });
    const out = [];
    for (const p of pairs) {
      if (partUsed.has(p.i) || fieldUsed.has(p.c)) continue;
      partUsed.add(p.i); fieldUsed.add(p.c);
      out.push({ i: p.i, field: fields[p.c] });
    }
    // Reserve: samme rekkefølge som i PasientSky, men bare når antallet
    // journalfelt er nøyaktig likt antallet overskrifter.
    const strongIdx = fields.map((f, c) => (f.strong ? c : -1)).filter((c) => c !== -1);
    if (strongIdx.length === nHeadings) {
      specs.forEach((spec, i) => {
        if (!spec || !spec.positional || partUsed.has(i)) return;
        const c = strongIdx[i];
        if (c === undefined || fieldUsed.has(c)) return;
        partUsed.add(i); fieldUsed.add(c);
        out.push({ i, field: fields[c] });
      });
    }
    return out.sort((a, b) => a.i - b.i);
  }

  /* ---------- fylling (React/rammeverk-vennlig) ---------- */
  function setNativeValue(el, value) {
    const proto = el.tagName === "TEXTAREA"
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
  }

  function fillField(el, value) {
    el.focus();
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      setNativeValue(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.dispatchEvent(new Event("blur", { bubbles: true }));
      return;
    }
    if (el.isContentEditable) {
      fillContentEditable(el, value);
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.dispatchEvent(new Event("blur", { bubbles: true }));
    }
  }

  // Simuler innliming av ren tekst. Rike editorer (Draft.js, ProseMirror,
  // Slate, Quill) har egne paste-håndterere som splitter på linjeskift og
  // bevarer avsnitt. Returnerer true hvis en håndterer konsumerte hendelsen.
  function pasteInto(el, text) {
    try {
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      let ev;
      try {
        ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
      } catch (e) { ev = null; }
      if (!ev) return false;
      if (!ev.clipboardData) {
        try { Object.defineProperty(ev, "clipboardData", { value: dt }); } catch (e) {}
      }
      el.dispatchEvent(ev);
      return ev.defaultPrevented === true;
    } catch (e) { return false; }
  }

  // Fyll et contenteditable-felt og bevar alle avsnitt.
  function fillContentEditable(el, value) {
    el.focus();
    // marker alt eksisterende innhold (så innliming/innsetting erstatter det)
    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) {}

    // 1) Simulert innliming – beste metode for Draft.js m.fl.
    if (pasteInto(el, value)) return;

    // 2) execCommand insertText med full tekst (mange editorer takler \n her)
    try { if (document.execCommand("insertText", false, value)) return; } catch (e) {}

    // 3) linje for linje med avsnittsskift
    let cleared = false;
    try { cleared = document.execCommand("delete", false, null); } catch (e) {}
    if (!cleared) { try { el.textContent = ""; } catch (e) {} }
    const lines = String(value).split("\n");
    let usedExec = true;
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) {
        let ok = false;
        try { ok = document.execCommand("insertParagraph", false, null); } catch (e) {}
        if (!ok) { usedExec = false; break; }
      }
      if (lines[i]) {
        let ok = false;
        try { ok = document.execCommand("insertText", false, lines[i]); } catch (e) {}
        if (!ok) { usedExec = false; break; }
      }
    }
    if (usedExec) return;

    // 4) siste utvei: bygg <div>-blokker direkte
    el.textContent = "";
    const frag = document.createDocumentFragment();
    lines.forEach((line) => {
      const div = document.createElement("div");
      div.textContent = line || "";
      if (!line) div.appendChild(document.createElement("br"));
      frag.appendChild(div);
    });
    el.appendChild(frag);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }

  /* ---------- toast ---------- */
  let toastTimer = null;
  function toast(msg, kind) {
    let t = document.getElementById("flk-toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "flk-toast";
      (document.body || document.documentElement).appendChild(t);
    }
    t.textContent = msg;
    t.className = "flk-toast flk-show" + (kind ? " flk-" + kind : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = "flk-toast"; }, 4200);
  }

  /* ---------- avsender (hilsen) ---------- */
  function signatureFor(settings) {
    const name = String((settings && settings.senderName) || "").trim();
    const office = String((settings && settings.senderOffice) || "").trim();
    return name ? "Hilsen " + name + (office ? "\n" + office : "") : "";
  }
  // Bytt {signatur}, {navn} og {legekontor} i en mal. missing = malen bruker
  // navnet, men avsender er ikke fylt ut i innstillingene.
  function applySender(text, settings) {
    const t = String(text || "");
    if (!/\{(signatur|navn|legekontor)\}/i.test(t)) return { text: t, missing: false };
    const name = String((settings && settings.senderName) || "").trim();
    const office = String((settings && settings.senderOffice) || "").trim();
    return {
      text: t.replace(/\{signatur\}/gi, signatureFor(settings))
        .replace(/\{navn\}/gi, name)
        .replace(/\{legekontor\}/gi, office),
      missing: !name && /\{(signatur|navn)\}/i.test(t)
    };
  }

  function frameKey() {
    return location.origin + location.pathname;
  }
  // «Form» på en frame-adresse: segmenter med ID-er (tall, uuid/hex) byttes
  // ut med *, så /dialog/12345 og /dialog/67890 regnes som samme vindu.
  function frameShape(key) {
    try {
      const u = new URL(key);
      const segs = u.pathname.split("/").map((seg) =>
        (/\d{3,}/.test(seg) || /^[0-9a-f-]{8,}$/i.test(seg) ? "*" : seg));
      return u.origin + segs.join("/");
    } catch (e) { return String(key || ""); }
  }
  // Hører en lagret kobling til denne framen? Samme adresse, eller samme
  // vindustype med ny ID (PasientSky-vinduer kan få ny adresse hver gang).
  function sameFrame(key) {
    if (!key) return false;
    const mine = frameKey();
    return key === mine || frameShape(key) === frameShape(mine);
  }

  window.FLK = {
    DEFAULTS, get, set, remove, getPrefixed, onChanged,
    getSettings, getFieldMap, getTransfer, TRANSFER_TTL_MS,
    splitByHeadings, normHeading,
    isEditable, editableFrom, cssPath, captureAttrs, findElement,
    normName, findJournalFields, assignJournalFields, sameFrame,
    visibleEditors: editorRoots, isVisible, isOwnUi, signatureFor, applySender,
    setNativeValue, fillField, fillContentEditable, toast, frameKey
  };
})();
