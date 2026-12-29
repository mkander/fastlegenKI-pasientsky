/* lmg.js — sidepanelet for legemiddelgjennomgang (lmg.html).
 *
 * All pasienttekst finnes bare i minnet mens panelet er åpent; ingenting
 * lagres. Lesing skjer bare når legen trykker «Hent fra journalen», og
 * Claude kalles bare når legen trykker «Få forslag fra Claude». Journalen
 * endres aldri: notatet kopieres til utklippstavlen. */
(function () {
  "use strict";
  const K = window.LMG;
  const $ = (id) => document.getElementById(id);
  const TILGANG = { origins: ["https://client.pasientsky.forskrivning.no/*", "https://www.dmp.no/*"] };
  const KONSULTERT = ["pasienten", "pårørende", "hjemmesykepleien", "sykehjem", "apotek", "spesialist"];
  const VURDERT = ["indikasjon", "effekt", "dosering og nyrefunksjon", "bivirkninger", "interaksjoner",
    "risikolegemidler", "dobbeltbehandling", "underbehandling", "etterlevelse", "seponering/nedtrapping"];
  const GRAD = { 1: "Bør unngås", 2: "Forholdsregler bør tas", 3: "Ingen tiltak nødvendig" };
  const FELT = ["alder", "kjonn", "blodtrykk", "egfr", "prover", "sykdommer", "plager", "maal", "behov", "sted",
    "konsultertAnnet", "oppfolging", "ansvarlig"];
  const KRYSS = ["samstemt", "ingenTiltak", "listeOppdatert"];

  let meds = [];
  let tiltak = [];
  let ix = { tilgjengelig: false, funn: [], ikkeSjekket: [], ikkeVurdert: [] };
  let ixValg = {};      // nøkkel → { med, tekst }
  let pasient = "";     // vises i panelet, sendes aldri
  let brukteKi = false;
  let fest = null;
  let avsender = "";
  let hentet = false;   // er noe hentet fra journalen siden sist panelet var tomt?
  let runde = 0;        // øker når pasienten byttes, så sene KI-svar forkastes

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  const boks = (tekst, cls) => el("div", "boks " + (cls || ""), tekst);

  function kryssliste(id, navn) {
    for (const v of navn) {
      const l = el("label", "kryss");
      const i = el("input");
      i.type = "checkbox"; i.value = v;
      l.append(i, " " + v.charAt(0).toUpperCase() + v.slice(1));
      $(id).append(l);
    }
  }
  const krysset = (id) => Array.from($(id).querySelectorAll("input:checked")).map((i) => i.value);

  /* ---------- tømme ---------- */
  function tom() {
    runde++;
    meds = []; tiltak = []; ixValg = {}; pasient = ""; brukteKi = false; hentet = false;
    FELT.forEach((f) => { $(f).value = ""; });
    $("ansvarlig").value = avsender;
    document.querySelectorAll('main input[type="checkbox"]').forEach((c) => { c.checked = false; });
    ["valg", "hentVarsler", "kiStatus", "kopiStatus"].forEach((i) => $(i).replaceChildren());
    $("limTekst").value = "";
    $("ki").disabled = false;
    tegnAlt();
  }

  /* ---------- hente fra journalen ---------- */
  const harTilgang = () => chrome.permissions.contains(TILGANG).catch(() => false);

  async function lesFane() {
    // ?fane= brukes bare når siden åpnes som egen fane (testene)
    const fast = Number(new URLSearchParams(location.search).get("fane"));
    const tab = fast ? await chrome.tabs.get(fast) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
    if (!tab || !/^https:\/\/([^/]+\.)?pasientsky\.no\//.test(tab.url || "")) {
      throw new Error("Gå til PasientSky-fanen med pasientens journal, og trykk på nytt.");
    }
    const res = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["lmg-les.js"] });
    return res.map((r) => r.result).filter(Boolean);
  }

  async function hent() {
    $("hent").disabled = true;
    $("valg").replaceChildren();
    try {
      $("tilgang").hidden = await harTilgang();
      const rammer = await lesFane();
      const s = K.samle(rammer);
      if (s.valg) {
        const b = boks("Flere journaler er åpne. Hvem gjelder gjennomgangen?", "varsel");
        for (const v of s.valg) {
          const k = el("button", "lett", v.tekst);
          k.type = "button";
          k.onclick = () => { $("valg").replaceChildren(); bruk(K.samle(rammer, v.i)); };
          b.append(el("br"), k);
        }
        $("valg").append(b);
      } else bruk(s);
    } catch (e) {
      $("hentVarsler").replaceChildren(boks((e && e.message) || String(e), "feil"));
    }
    $("hent").disabled = false;
  }

  function bruk(s) {
    if (s.feil) { $("hentVarsler").replaceChildren(boks(s.feil, "feil")); return; }
    // Blankt ark ved ny henting, så ingenting fra forrige pasient blir hengende
    // igjen. Unntak: samme navngitte pasient, eller første henting.
    const ny = s.liste ? s.liste.pasient : "";
    if (hentet && !(ny && ny === pasient)) tom();
    hentet = true;
    pasient = ny;
    if (s.liste) {
      meds = s.liste.items.filter((m) => m.aktiv).map((m) => Object.assign({}, m));
      const inaktive = s.liste.items.length - meds.length;
      if (inaktive) s.varsler.push(inaktive + " legemiddel(er) er ikke markert som aktive og er utelatt.");
    }
    if (s.notat && !$("sykdommer").value.trim()) $("sykdommer").value = s.notat;
    $("hentVarsler").replaceChildren(...s.varsler.map((v) => boks(v, "varsel")));
    tegnAlt();
  }

  /* ---------- tegne ---------- */
  function tegnMeds() {
    $("pasient").hidden = !meds.length;
    $("pasient").textContent = (pasient ? pasient + " – " : "") + meds.length + " legemidler";
    $("meds").replaceChildren(...meds.map((m, i) => {
      const r = el("div", "med");
      const t = el("div");
      t.append(el("b", "", [m.navn, m.form, m.styrke].filter(Boolean).join(" ")));
      const under = [m.dose, m.bruk].filter(Boolean).join(" · ");
      if (under) t.append(el("small", "", under));
      if (m.sfmVarsel) t.append(el("small", "g2", "Forskrivningsmodulen varsler interaksjon"));
      const s = el("select");
      s.setAttribute("aria-label", "Type for " + m.navn);
      for (const [v, n] of [["ukjent", "Velg type"], ["fast", "Fast"], ["behov", "Ved behov"], ["kur", "Kur"]]) s.append(new Option(n, v));
      s.value = m.type;
      s.onchange = () => { m.type = s.value; tegnNotat(); };
      const x = el("button", "lett", "×");
      x.type = "button"; x.title = "Fjern fra gjennomgangen";
      x.setAttribute("aria-label", "Fjern " + m.navn);
      x.onclick = () => { meds.splice(i, 1); tegnAlt(); };
      r.append(t, s, x);
      return r;
    }));
  }

  function tegnIx() {
    ix = K.interaksjoner(meds, fest);
    const ut = [];
    if (!meds.length) ut.push(el("p", "hint", "Hent eller legg inn legemidler først."));
    else if (!ix.tilgjengelig) ut.push(boks("Interaksjonsdata er ikke lastet ned ennå. Ingenting er sjekket.", "feil"));
    else {
      ut.push(el("p", "hint", "Kilde: FEST (DMP), " + ix.dato + ". Oppdateres automatisk."));
      const alder = (Date.now() - Date.parse(ix.dato)) / 864e5;
      if (alder > 45) ut.push(boks("Interaksjonsdataene er " + Math.round(alder) + " dager gamle.", "varsel"));
      if (ix.ikkeSjekket.length) ut.push(boks("Ikke sjekket (ikke gjenkjent): " + ix.ikkeSjekket.join("; "), "varsel"));
      if (ix.ikkeVurdert.length) ut.push(boks("FEST har ikke vurdert interaksjoner for: " + ix.ikkeVurdert.join("; "), "varsel"));
      if (!ix.funn.length) ut.push(el("p", "", "Ingen treff i FEST for de legemidlene som ble gjenkjent."));
    }
    for (const f of ix.funn) {
      const key = [f.a, f.b, f.konsekvens].join("|");
      const v = ixValg[key] || (ixValg[key] = { med: false, tekst: f.a + " + " + f.b + ": " + f.konsekvens + " (" + (GRAD[f.grad] || "ukjent grad").toLowerCase() + ")" });
      const k = el("div", "kort");
      k.append(el("div", "grad g" + f.grad, GRAD[f.grad] || "Ukjent grad"), el("b", "", f.a + " + " + f.b), el("p", "", f.konsekvens));
      if (f.situasjon) k.append(el("p", "", "Gjelder: " + f.situasjon));
      if (f.handtering) k.append(el("p", "", "Håndtering: " + f.handtering));
      const l = el("label", "kryss");
      const c = el("input"); c.type = "checkbox"; c.checked = v.med;
      c.onchange = () => { v.med = c.checked; tegnNotat(); };
      l.append(c, " Ta med i notatet");
      k.append(l);
      ut.push(k);
    }
    $("ix").replaceChildren(...ut);
  }

  function tegnTiltak() {
    $("tiltak").replaceChildren(...tiltak.map((t, i) => {
      const k = el("div", "kort");
      if (t.kategori) k.append(el("div", "grad " + ({ høy: "g1", middels: "g2" }[t.alvorlighet] || "g3"), t.kategori + " · " + t.alvorlighet + " prioritet"));
      if (t.legemidler && t.legemidler.length) k.append(el("b", "", t.legemidler.join(" + ")));
      if (t.funn) k.append(el("p", "", t.funn));
      if (t.begrunnelse) k.append(el("p", "hint", t.begrunnelse));
      const ta = el("textarea"); ta.rows = 2; ta.value = t.tekst;
      ta.setAttribute("aria-label", "Tekst i notatet");
      ta.oninput = () => { t.tekst = ta.value; tegnNotat(); };
      const rad = el("div", "valgrad");
      const s = el("select"); s.setAttribute("aria-label", "Valg for tiltaket");
      for (const [v, n] of [["", "Ta stilling"], ["utfores", "Utføres"], ["senere", "Vurderes senere"], ["nei", "Ikke aktuelt"]]) s.append(new Option(n, v));
      s.value = t.valg;
      s.onchange = () => { t.valg = s.value; tegnNotat(); };
      const flytt = (d, tegn, navn) => {
        const b = el("button", "lett", tegn); b.type = "button"; b.setAttribute("aria-label", navn);
        b.disabled = i + d < 0 || i + d >= tiltak.length;
        b.onclick = () => { tiltak.splice(i + d, 0, tiltak.splice(i, 1)[0]); tegnTiltak(); tegnNotat(); };
        return b;
      };
      const x = el("button", "lett", "×"); x.type = "button"; x.setAttribute("aria-label", "Fjern tiltaket");
      x.onclick = () => { tiltak.splice(i, 1); tegnTiltak(); tegnNotat(); };
      rad.append(s, flytt(-1, "↑", "Flytt opp"), flytt(1, "↓", "Flytt ned"), x);
      k.append(ta, rad);
      return k;
    }));
  }

  function tilstand() {
    const s = { meds, tiltak };
    FELT.forEach((f) => { s[f] = $(f).value; });
    KRYSS.forEach((f) => { s[f] = $(f).checked; });
    s.konsultert = krysset("konsultert").concat($("konsultertAnnet").value.trim() || []);
    s.vurdert = krysset("vurdert");
    s.interaksjoner = ix.funn.map((f) => ixValg[[f.a, f.b, f.konsekvens].join("|")]).filter(Boolean);
    s.stotte = [];
    if (ix.tilgjengelig && meds.length > ix.ikkeSjekket.length) s.stotte.push("FEST interaksjonsdata (" + ix.dato + ")");
    if (brukteKi) s.stotte.push("KI-forslag (Claude), vurdert av lege");
    return s;
  }

  function tegnNotat() {
    const s = tilstand();
    const k = K.krav(s);
    const ut = [];
    if (k.mangler.length) ut.push(boks("Mangler for takst 2ld: " + k.mangler.join("; ") + ".", "feil"));
    k.varsler.forEach((v) => ut.push(boks(v, "varsel")));
    if (!ut.length) ut.push(boks("Behov, konsulterte og tiltak er dokumentert.", "ok"));
    $("krav").replaceChildren(...ut);
    $("notat").value = K.notat(s);
    $("kopiStatus").replaceChildren();
  }
  function tegnAlt() { tegnMeds(); tegnIx(); tegnTiltak(); tegnNotat(); }

  /* ---------- interaksjonsdata ---------- */
  let festJobb = null;
  function oppdaterFest() {
    if (festJobb) return festJobb;
    festJobb = (async () => {
      if (!fest) { fest = await FEST.lagret(); if (fest) tegnFest(); }
      if (!(await harTilgang())) return;
      if (!fest) $("festStatus").replaceChildren(boks("Henter interaksjonsdata fra DMP. Det tar noen sekunder første gang."));
      try {
        const ny = await FEST.oppdater(fest);
        if (ny) { fest = ny; tegnFest(); }
        $("festStatus").replaceChildren();
      } catch (e) {
        $("festStatus").replaceChildren(boks("Klarte ikke å oppdatere interaksjonsdataene. " + ((e && e.message) || e) +
          (fest ? " Bruker utgaven fra " + fest.dato + "." : ""), "varsel"));
      }
    })().finally(() => { festJobb = null; });
    return festJobb;
  }
  function tegnFest() { tegnIx(); tegnNotat(); }

  /* ---------- Claude ---------- */
  async function ki() {
    if (!meds.length) { $("kiStatus").replaceChildren(boks("Hent eller legg inn legemidler først.", "feil")); return; }
    const min = runde;
    $("ki").disabled = true;
    $("kiStatus").replaceChildren(boks("Claude vurderer listen …"));
    const s = tilstand();
    // Bare disse feltene sendes. Pasientnavnet er ikke med, og navnet fjernes
    // fra fritekst hvis det står der.
    const vask = (v) => {
      let t = K.utenFnr(v);
      for (const d of pasient.split(/[\s,]+/).filter((x) => x.length > 2)) {
        t = t.replace(new RegExp("(^|[^\\p{L}])" + d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}])", "giu"), "$1[navn]");
      }
      return t;
    };
    const data = {
      legemidler: meds.map((m) => ({ navn: m.navn, form: m.form, styrke: m.styrke, dosering: vask(m.dose), bruksomrade: vask(m.bruk), type: m.type })),
      interaksjoner: ix.funn.map((f) => ({ a: f.a, b: f.b, grad: GRAD[f.grad] || "", konsekvens: f.konsekvens })),
      ikkeSjekket: ix.ikkeSjekket.concat(ix.ikkeVurdert)
    };
    for (const f of ["alder", "kjonn", "blodtrykk", "egfr", "prover", "sykdommer", "plager", "maal"]) data[f] = vask(s[f]);
    let r;
    try { r = await chrome.runtime.sendMessage({ action: "flkLmg", data }); }
    catch (e) { r = { ok: false, error: (e && e.message) || String(e) }; }
    if (min !== runde) return; // pasienten er byttet i mellomtiden
    $("ki").disabled = false;
    if (!r || !r.ok) { $("kiStatus").replaceChildren(boks((r && r.error) || "Ukjent feil.", "feil")); return; }
    brukteKi = true;
    // Forslag legen allerede har tatt stilling til, og egne tiltak, beholdes.
    tiltak = tiltak.filter((t) => t.valg || !t.kategori).concat(r.forslag.map((f) => ({
      legemidler: f.legemidler, kategori: f.kategori, alvorlighet: f.alvorlighet,
      funn: f.funn, begrunnelse: f.begrunnelse, tekst: f.tiltak, valg: ""
    })));
    const ut = [boks(r.forslag.length ? r.forslag.length + " forslag. Ta stilling til hvert av dem." : "Claude hadde ingen forslag.")];
    if (r.mangler.length) ut.push(boks("Opplysninger som ville gjort vurderingen sikrere: " + r.mangler.join("; "), "varsel"));
    $("kiStatus").replaceChildren(...ut);
    tegnTiltak(); tegnNotat();
  }

  /* ---------- kopiere ---------- */
  async function kopier() {
    // Er en annen pasient åpen nå enn den gjennomgangen gjelder?
    let annen = "";
    if (pasient) {
      try {
        const navn = (await lesFane()).map((r) => r.liste && r.liste.pasient).filter(Boolean);
        if (navn.length && navn.indexOf(pasient) === -1) annen = navn[0];
      } catch (e) { /* fanen er byttet; da er det ingenting å sammenligne med */ }
    }
    const st = $("kopiStatus");
    try {
      $("notat").select();
      if (!document.execCommand("copy")) await navigator.clipboard.writeText($("notat").value);
      st.replaceChildren(boks("Notatet er kopiert.", "ok"));
    } catch (e) {
      st.replaceChildren(boks("Kopiering feilet. Merk teksten og trykk Ctrl+C.", "feil"));
    }
    if (annen) st.append(boks("Notatet gjelder " + pasient + ", men PasientSky viser nå " + annen + ".", "feil"));
  }

  /* ---------- oppstart ---------- */
  async function innstillinger() {
    const { settings } = await chrome.storage.sync.get("settings");
    const paa = !!(settings && settings.lmgEnabled);
    avsender = (settings && settings.senderName) || "";
    if (!$("ansvarlig").value) $("ansvarlig").value = avsender;
    $("av").hidden = paa;
    $("alt").hidden = !paa;
    if (paa) { $("tilgang").hidden = await harTilgang(); tegnNotat(); oppdaterFest(); }
  }

  kryssliste("konsultert", KONSULTERT);
  kryssliste("vurdert", VURDERT);
  $("hent").onclick = hent;
  $("tom").onclick = tom;
  $("ki").onclick = ki;
  $("kopier").onclick = kopier;
  $("tilInnst").onclick = () => chrome.runtime.openOptionsPage();
  $("giTilgang").onclick = async () => {
    if (await chrome.permissions.request(TILGANG)) { $("tilgang").hidden = true; oppdaterFest(); hent(); }
  };
  $("limLegg").onclick = () => {
    meds = meds.concat(K.tolkLinjer($("limTekst").value));
    $("limTekst").value = "";
    tegnAlt();
  };
  $("nyttTiltak").onclick = () => { tiltak.push({ tekst: "", valg: "utfores" }); tegnTiltak(); tegnNotat(); $("tiltak").lastChild.querySelector("textarea").focus(); };
  FELT.forEach((f) => $(f).addEventListener("input", tegnNotat));
  document.querySelector("main").addEventListener("change", (e) => { if (e.target.closest("#konsultert, #vurdert") || KRYSS.includes(e.target.id)) tegnNotat(); });
  chrome.storage.onChanged.addListener((c, omr) => { if (omr === "sync" && c.settings) innstillinger(); });

  (async () => {
    await innstillinger();
    tegnAlt();
  })();
})();
