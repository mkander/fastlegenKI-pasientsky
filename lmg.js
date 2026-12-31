/* lmg.js — sidepanelet for legemiddelgjennomgang (lmg.html).
 *
 * All pasienttekst finnes bare i minnet mens panelet er åpent; ingenting
 * lagres. Lesing og kall til Claude skjer når legen trykker på knappene, eller
 * når panelet åpnes hvis legen har slått på automatikk (settings.lmgAuto).
 * Journalen endres aldri: notatet kopieres til utklippstavlen. */
(function () {
  "use strict";
  const K = window.LMG;
  const $ = (id) => document.getElementById(id);
  const TILGANG = { origins: ["https://client.pasientsky.forskrivning.no/*", "https://www.dmp.no/*"] };
  const KONSULTERT = ["pasienten", "pårørende", "hjemmesykepleien", "sykehjem", "apotek", "spesialist"];
  const VURDERT = ["indikasjon", "effekt", "dosering", "nyrefunksjon", "bivirkninger", "interaksjoner",
    "risikolegemidler", "dobbeltbehandling", "underbehandling", "etterlevelse", "seponering/nedtrapping"];
  // Ett klikk fyller både hvor/hvordan og at pasienten er konsultert.
  const STEDER = [["På kontoret", "på legekontoret med pasienten til stede"], ["Telefon", "på telefon med pasienten"],
    ["Video", "på video med pasienten"], ["Hjemmebesøk", "på hjemmebesøk hos pasienten"],
    ["Reseptfornyelse", "ved reseptfornyelse, uten pasienten til stede"]];
  const RESEPT = STEDER[4][1];
  const KILDER = ["journal", "epikriser", "legens kjennskap til pasienten"];
  const VALG = [["utfores", "Utføres"], ["senere", "Senere"], ["uendret", "Uendret"], ["nei", "Utelat"]];
  // Hvorfor forslaget ikke følges. Velges av legen, aldri av Claude.
  const grunnerFor = (t) => K.grunner(t).map((g, i) => ["ABCD"[i], g]);
  const GRAD = { 1: "Bør unngås", 2: "Forholdsregler bør tas", 3: "Ingen tiltak nødvendig" };
  const FELT = ["alder", "kjonn", "blodtrykk", "egfr", "prover", "sykdommer", "plager", "maal", "behov", "sted",
    "konsultertAnnet", "oppfolging", "ansvarlig"];
  const KRYSS = ["bekreft", "samstemt", "ingenTiltak", "listeOppdatert", "bestilt"];

  let meds = [];
  let tiltak = [];
  let ix = { tilgjengelig: false, funn: [], ikkeSjekket: [], ikkeVurdert: [] };
  let ixValg = {};      // nøkkel → { med, tekst }
  let pasient = "";     // vises i panelet, sendes aldri
  let brukteKi = false;
  let fest = null;
  let avsender = "";
  let auto = false;     // hent og vurder når panelet åpnes
  let behovForslag = false;  // behovet er skrevet av Claude og ikke rettet av legen
  let behovGrunnlag = ""; // Claudes setning uten risikoene, som hentes fra forslagene
  let sistUendret = null; // forslaget tastene A–D gjelder
  let oppfEgen = false; // legen har selv skrevet i Oppfølging
  let hentet = false;   // er noe hentet fra journalen siden sist panelet var tomt?
  let skriv = { nokkel: "", status: "", svar: null, lofte: null }; // notatet Claude skriver ut fra beslutningene
  let skrivTid = null;  // venter på at svarene skal stå stille før Claude skriver
  let sistNotat = "";   // teksten panelet sist satte inn; avviker feltet, har legen rettet den
  let kopierer = false;
  let sjekkTid = null;  // venter på at notatet skal stå stille før det leses gjennom
  let sjekk = { tekst: "", status: "", funn: [] }; // Claudes gjennomlesing av akkurat denne teksten
  let bekreftetUtenAndre = false; // bekreftet mens teksten sa at andre ikke trenger å spørres
  let andreAvklart = "";  // hvem som var konsultert da legen avklarte at andre ikke trengs
  let bestiltFor = "";    // oppfølgingen som sto der da legen krysset av for bestilt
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
    behovForslag = false; behovGrunnlag = ""; sistUendret = null; oppfEgen = false; bekreftetUtenAndre = false; andreAvklart = ""; bestiltFor = "";
    $("notat").value = sistNotat = "";
    FELT.forEach((f) => { $(f).value = ""; });
    $("ansvarlig").value = avsender;
    document.querySelectorAll('main input[type="checkbox"]').forEach((c) => { c.checked = false; });
    ["valg", "hentVarsler", "kiStatus", "kiMangler", "kopiStatus"].forEach((i) => $(i).replaceChildren());
    $("limTekst").value = "";
    $("ki").disabled = $("ingen").disabled = false;
    lukkFerdig();
    standard();
    tegnAlt();
  }
  // Vanligst: på kontoret med pasienten til stede. Legen kan velge noe annet.
  function standard() {
    $("sted").value = STEDER[0][1];
    $("konsultert").querySelector('input[value="pasienten"]').checked = true;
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

  // vurder: spør Claude straks listen er hentet. selv: startet av automatikken,
  // og da spørres det ikke på nytt om en pasient som alt er vurdert.
  let henter = false;
  async function hent(vurder, selv) {
    if (henter) return;
    henter = true;
    $("hent").disabled = $("hentVurder").disabled = true;
    const ferdig = (s) => { if (bruk(s) && vurder && !(selv && brukteKi)) (typeof vurder === "function" ? vurder : ki)(); };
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
          k.onclick = () => { $("valg").replaceChildren(); ferdig(K.samle(rammer, v.i)); };
          b.append(el("br"), k);
        }
        $("valg").append(b);
      } else ferdig(s);
    } catch (e) {
      $("hentVarsler").replaceChildren(boks((e && e.message) || String(e), "feil"));
    }
    henter = false;
    $("hent").disabled = $("hentVurder").disabled = false;
  }

  function bruk(s) {
    if (s.feil) { $("hentVarsler").replaceChildren(boks(s.feil, "feil")); return false; }
    // Blankt ark ved ny henting, så ingenting fra forrige pasient blir hengende
    // igjen. Unntak: samme navngitte pasient, eller første henting.
    const ny = s.pasient;
    if (hentet && !K.sammeNavn(ny, pasient)) tom();
    hentet = true;
    pasient = ny;
    if (s.liste) {
      meds = s.liste.items.filter((m) => m.aktiv).map((m) => Object.assign({}, m));
      const inaktive = s.liste.items.length - meds.length;
      if (inaktive) s.varsler.push(inaktive + " legemiddel(er) er ikke markert som aktive og er utelatt.");
    }
    if (s.notat && !$("sykdommer").value.trim()) $("sykdommer").value = s.notat;
    for (const f of ["alder", "kjonn"]) if (s[f] && !$(f).value) $(f).value = s[f];
    $("hentVarsler").replaceChildren(...s.varsler.map((v) => boks(v, "varsel")));
    $("medDel").open = !meds.length || meds.some((m) => m.type === "ukjent");
    tegnAlt();
    return !!s.liste;
  }

  /* ---------- tegne ---------- */
  function tegnMeds() {
    $("hentHint").hidden = !!meds.length;
    $("pasient").hidden = !meds.length;
    $("pasient").textContent = (pasient ? pasient + " – " : "") + meds.length + " legemidler";
    $("alleFaste").hidden = !meds.some((m) => m.type === "ukjent");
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
      s.onchange = () => { m.type = s.value; tegnMeds(); tegnNotat(); };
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
    const lave = el("details");
    lave.append(el("summary", "", "Uten behov for tiltak (" + ix.funn.filter((f) => f.grad === 3).length + ")"));
    for (const f of ix.funn) {
      const key = [f.a, f.b, f.konsekvens].join("|");
      const v = ixValg[key] || (ixValg[key] = { med: f.grad === 1 || f.grad === 2, tekst: f.a + " + " + f.b + ": " + f.konsekvens + " (" + (GRAD[f.grad] || "ukjent grad").toLowerCase() + ")" });
      const k = el("div", "kort");
      k.append(el("div", "grad g" + f.grad, GRAD[f.grad] || "Ukjent grad"), el("b", "", f.a + " + " + f.b), el("p", "", f.konsekvens));
      if (f.situasjon) k.append(el("p", "", "Gjelder: " + f.situasjon));
      if (f.handtering) k.append(el("p", "", "Håndtering: " + f.handtering));
      const l = el("label", "kryss");
      // Treff som krever noe, står alltid i notatet. Legen kan si at de er vurdert.
      const felt = f.grad <= 2 ? "ok" : "med";
      const c = el("input"); c.type = "checkbox"; c.checked = !!v[felt];
      c.onchange = () => { v[felt] = c.checked; tegnNotat(); };
      l.append(c, f.grad <= 2 ? " Vurdert, ingen tiltak nødvendig" : " Ta med i notatet");
      k.append(l);
      if (f.grad === 3) lave.append(k); else ut.push(k);
    }
    if (lave.children.length > 1) ut.push(lave);
    $("ix").replaceChildren(...ut);
  }

  // Tastene 1–4 gjelder det første forslaget som ikke er tatt stilling til.
  const neste = () => tiltak.findIndex((t) => !t.valg);
  function velg(t, v) {
    t.valg = t.valg === v ? "" : v;
    visTekst(t);
    sistUendret = t.valg === "uendret" ? t : null;
    tegnTiltak(); tegnOppfolging(); tegnBehov(); tegnNotat();
    // Begrunnelse er frivillig, så neste forslag vises uansett.
    const k = $("tiltak").children[neste() < 0 ? tiltak.indexOf(t) : neste()];
    if (k) { k.focus({ preventScroll: true }); k.scrollIntoView({ block: "nearest" }); }
  }
  // Hvert valg har sin egen tekst, så en rettet beslutning aldri havner under «uendret».
  function visTekst(t) {
    if (!t.tekster) return;
    const v = t.tekster[t.valg] == null ? "utfores" : t.valg;
    t.tekst = t.tekster[v];
  }
  function grunn(t, g) {
    t.grunner = t.grunner.includes(g) ? t.grunner.filter((x) => x !== g) : t.grunner.concat(g);
    tegnTiltak(); tegnNotat();
  }
  // Risikoene i behovet er de samme som forslagene legen svarer på. Er et
  // forslag ikke aktuelt, går risikoen ut av behovet også.
  // Bare de tre viktigste tas med; de andre besvares i vurderingen.
  const TYNGDE = { høy: 0, middels: 1, lav: 2 };
  function tegnBehov() {
    if (!behovForslag) return;
    const r = tiltak.filter((t) => t.valg !== "nei" && (t.gjelder === "legemiddel" || t.alvorlighet !== "lav"))
      .sort((a, b) => (TYNGDE[a.alvorlighet] ?? 1) - (TYNGDE[b.alvorlighet] ?? 1)).map((t) => (t.risiko || "").trim().replace(/\.$/, "")).filter(Boolean);
    $("behov").value = behovGrunnlag + (r.length ? " Risiko som er vurdert: " + Array.from(new Set(r)).slice(0, 3).join("; ") + "." : "");
  }
  // Oppfølging fylles fra det som utføres, og fra kontroller som trengs når et
  // legemiddel beholdes på tross av en risiko, til legen skriver selv.
  function tegnOppfolging() {
    if (oppfEgen) return;
    const o = tiltak.map((t) => ((t.valg === "utfores" ? t.oppfolging : t.valg === "uendret" ? t.oppfolgingUendret : "") || "").trim().replace(/\.$/, "")).filter(Boolean);
    $("oppfolging").value = Array.from(new Set(o)).map((x) => x + ".").join(" ");
  }

  function tegnTiltak() {
    const naa = neste();
    $("tastHint").hidden = naa < 0;
    $("tiltak").replaceChildren(...tiltak.map((t, i) => {
      const k = el("div", "kort" + (t.valg && t.kategori ? " valgt" : "") + (t.valg === "nei" ? " nei" : "") + (i === naa ? " naa" : ""));
      k.tabIndex = -1;
      if (t.kategori) k.append(el("div", "grad " + ({ høy: "g1", middels: "g2" }[t.alvorlighet] || "g3"), t.kategori + " · " + t.alvorlighet + " prioritet"));
      if (t.legemidler && t.legemidler.length) k.append(el("b", "hva", t.legemidler.join(" + ")));
      const ta = el("textarea", "anbefaling"); ta.rows = 3; ta.value = t.tekst;
      ta.setAttribute("aria-label", "Tekst i notatet");
      ta.oninput = () => {
        t.tekst = ta.value;
        if (t.tekster) t.tekster[t.valg || "utfores"] = ta.value;
        tegnNotat();
      };
      const rad = el("div", "valgrad");
      const knapper = VALG.filter(([v]) => t.kategori || v !== "uendret").map(([v, n]) => {
        const b = el("button", "lett valgknapp", v === "uendret" && /nytt|kontroll/.test(t.gjelder) ? "Ikke nå" : n); b.type = "button";
        b.setAttribute("aria-pressed", String(t.valg === v));
        // Andre klikk i et dobbeltklikk kan treffe neste forslag; det teller ikke.
        b.onclick = (e) => { if (e.detail < 2) velg(t, v); };
        return b;
      });
      const flytt = (d, tegn, navn) => {
        const b = el("button", "lett flytt", tegn); b.type = "button"; b.setAttribute("aria-label", navn);
        b.disabled = i + d < 0 || i + d >= tiltak.length;
        b.onclick = () => { tiltak.splice(i + d, 0, tiltak.splice(i, 1)[0]); tegnTiltak(); tegnNotat(); };
        return b;
      };
      rad.append(...knapper);
      const flytter = el("div", "flytter");
      flytter.append(flytt(-1, "↑", "Flytt opp"), flytt(1, "↓", "Flytt ned"));
      k.prepend(flytter);
      k.append(ta);
      if (t.funn) k.append(el("p", "funn", t.funn));
      if (t.begrunnelse) k.append(el("p", "funn", t.begrunnelse));
      k.append(rad);
      if (t.valg === "uendret") {
        const g = el("div", "grunner"); g.setAttribute("role", "group"); g.setAttribute("aria-label", "Begrunnelse");
        for (const [tast, n] of grunnerFor(t).filter(([, x]) => x !== K.SAMTALE || t.grunner.includes(x) || !utenPasient())) {
          const b = el("button", "lett"); b.type = "button";
          if (t === sistUendret) b.append(el("kbd", "", tast), " ");
          b.append(K.grunnTekst(n, { kilder: krysset("kilder"), konsultert: krysset("konsultert") }));
          b.setAttribute("aria-pressed", String(t.grunner.includes(n)));
          b.onclick = () => grunn(t, n);
          g.append(b);
        }
        k.append(g);
      }
      return k;
    }));
  }

  const utenPasient = () => K.utenPasient({ kilder: krysset("kilder"), konsultert: krysset("konsultert") });

  // Punkter det må finnes opplysninger for, før de krysses av automatisk.
  function dekning(v) {
    if (v === "nyrefunksjon") return /\d/.test($("egfr").value) || /(egfr|krea)\D*\d/i.test($("prover").value);
    if (v === "etterlevelse") return !utenPasient();
    return v !== "interaksjoner" || ix.tilgjengelig;
  }
  function synk() {
    if (!$("bekreft").checked) return;
    $("vurdert").querySelectorAll("input").forEach((i) => { if (/^(nyrefunksjon|interaksjoner|etterlevelse)$/.test(i.value)) i.checked = dekning(i.value); });
  }

  const ingenAndre = (s) => K.utenPasient(s) && !s.konsultert.length;
  function tilstand() {
    const s = { meds, tiltak };
    FELT.forEach((f) => { s[f] = $(f).value; });
    KRYSS.forEach((f) => { s[f] = $(f).checked; });
    s.konsultert = krysset("konsultert").concat($("konsultertAnnet").value.trim() || []);
    s.kilder = krysset("kilder");
    s.vurdert = krysset("vurdert");
    s.andreVurdert = ingenAndre(s) ? s.bekreft && bekreftetUtenAndre : !!andreAvklart && andreAvklart === s.konsultert.join();
    // Endres oppfølgingen, gjelder ikke krysset for bestilt lenger.
    if (s.bestilt && s.oppfolging !== bestiltFor) { s.bestilt = false; $("bestilt").checked = false; }
    s.interaksjoner = ix.funn.map((f) => Object.assign({ a: f.a, b: f.b, grad: f.grad }, ixValg[[f.a, f.b, f.konsekvens].join("|")]));
    s.sok = ix;
    s.stotte = [];
    if (ix.tilgjengelig && meds.length > ix.ikkeSjekket.length) s.stotte.push("FEST interaksjonssøk");
    if (brukteKi) s.stotte.push("KI-forslag (Claude), vurdert av lege");
    return s;
  }

  function tegnNotat() {
    $("punkter").textContent = VURDERT.filter(dekning).join(", ") + ".";
    const s = tilstand();
    $("kilder").hidden = s.sted !== RESEPT && !s.kilder.length;
    $("listeOrd").textContent = K.utenPasient(s) ? "kontrollert mot kildene over" : "samstemt";
    $("andreOrd").hidden = !ingenAndre(s);
    $("ingenHint").textContent = "Når du trykker, bekrefter du at ingen legemidler endres, at listen er " + (K.utenPasient(s) ? "kontrollert mot kildene" : "samstemt") +
      (ingenAndre(s) ? ", at det ikke er nødvendig å innhente opplysninger fra andre" : "") + ", og at du har vurdert " + VURDERT.filter(dekning).join(", ") + ". Claude skriver teksten ut fra journalen. Les den før du lagrer.";
    if (ferdig && ferdig.nokkel !== nokkel()) { ferdig.nokkel = nokkel(); $("ferdigStatus").replaceChildren(boks("Opplysningene er endret. Trykk «Ingen endringer» igjen for å få dem med i notatet.", "varsel")); }
    // Når Claude skriver notatet samlet, svarer teksten selv på begrunnelser og interaksjoner.
    s.skrives = brukteKi && skriv.status !== "feilet";
    const k = K.krav(s);
    const ut = [];
    if (k.mangler.length) ut.push(boks("Mangler for takst 2ld: " + k.mangler.join("; ") + ".", "feil"));
    const kort = k.mangler.map((m) => m.replace(/ \(.*/, "").toLowerCase());
    const uvalgt = tiltak.filter((t) => !t.valg).length;
    if (uvalgt) kort.push(uvalgt + " forslag");
    planSkriv(!kort.length && !ferdig, s);
    const skrevet = skriv.status === "klar";
    if (skrevet) k.skurrer = Array.from(new Set(k.skurrer.concat(K.kontrollSamlet(s, skriv.svar, skriv.nokkel))));
    k.skurrer.forEach((v) => ut.push(boks(v, "feil")));
    if (skrevet && k.skurrer.length || skriv.status === "feilet") {
      const b = skriv.status === "feilet" ? boks("Claude fikk ikke skrevet notatet: " + skriv.feil + " Notatet under er satt sammen av feltene.", "feil") : el("div");
      const kn = el("button", "lett", "La Claude skrive på nytt"); kn.type = "button"; kn.id = "skrivNytt";
      kn.onclick = () => { skriv = { nokkel: skriv.nokkel, data: skriv.data, status: "venter", svar: null }; tegnNotat(); skrivNotat(); };
      b.append(el("div")); b.lastChild.append(kn); ut.push(b);
    }
    const andre = K.trengerAndre(s);
    if (andre) {
      ut.push(andreBoks(() => { andreAvklart = s.konsultert.join(); tegnNotat(); }));
    }
    $("bestiltRad").hidden = !s.oppfolging.trim();
    k.varsler.forEach((v) => ut.push(boks(v, "varsel")));
    if (!ut.length) ut.push(boks("Behov, konsulterte og tiltak er dokumentert.", "ok"));
    $("krav").replaceChildren(...ut);
    planSjekk(skrevet);
    tegnSjekk(kort, k.skurrer.length + (andre ? 1 : 0));
    $("behovHint").hidden = !behovForslag;
    const antall = [["fast", "faste"], ["behov", "ved behov"], ["kur", "kur"], ["ukjent", "uten type"]]
      .map(([t, n]) => [meds.filter((m) => m.type === t).length, n]).filter(([a]) => a).map((a) => a.join(" "));
    $("medTittel").textContent = "Legemidler" + (antall.length ? ": " + antall.join(", ") : "");
    $("pasTittel").textContent = "Pasientopplysninger" + (s.alder || s.kjonn ? ": " + [s.kjonn, s.alder && s.alder + " år"].filter(Boolean).join(", ") : "");
    $("steder").childNodes.forEach((b, i) => b.setAttribute("aria-pressed", String(s.sted === STEDER[i][1])));
    $("ki").textContent = brukteKi ? "Vurder på nytt" : "Få forslag fra Claude";
    if (!kopierer) $("kopiStatus").replaceChildren();
    settNotat(skrevet ? K.samlet(s, skriv.svar) : K.notat(s));
  }
  // Det legen har rettet i notatet, overskrives aldri uten et klikk.
  const rettet = () => $("notat").value !== sistNotat;
  function settNotat(tekst) {
    if (tekst !== sistNotat && rettet()) {
      const b = boks("Notatet har dine rettelser, men opplysningene er endret siden. ", "varsel");
      const kn = el("button", "lett", "Bruk nytt notat"); kn.type = "button";
      kn.onclick = () => { $("notat").value = sistNotat; tegnNotat(); };
      b.append(el("div")); b.lastChild.append(kn); $("krav").append(b);
      return;
    }
    $("notat").value = sistNotat = tekst;
  }

  /* ---------- Claude skriver notatet ----------
   * Starter av seg selv når alle forslagene er besvart, og bare når Claude alt er
   * brukt for pasienten. Hvem som er konsultert, og legens navn, sendes ikke. */
  function beslutninger(s) {
    return tiltak.map((t, i) => ({ nr: i + 1, valg: t.valg === "uendret" && (t.gjelder === "nytt" || t.gjelder === "kontroll") ? "Ikke nå" : (VALG.find(([v]) => v === t.valg) || [])[1],
      legemidler: t.legemidler || [], tekst: vask(t.tekst), risiko: vask(t.risiko || ""), bakgrunn: vask([t.funn, t.begrunnelse].filter(Boolean).join(" ")), grunner: (t.grunner || []).map((g) => K.grunnTekst(g, s)) }))
      .filter((b) => b.tekst.trim() && b.valg !== "Utelat");
  }
  const tilClaude = (s) => ix.funn.map((f, n) => ({ a: f.a, b: f.b, grad: GRAD[f.grad] || "", konsekvens: f.konsekvens, ok: !!s.interaksjoner[n].ok }));
  function planSkriv(klar, s) {
    const data = klar && brukteKi ? Object.assign(grunnlag(), { interaksjoner: tilClaude(s), ikkeSjekket: ix.ikkeSjekket.concat(ix.ikkeVurdert),
      behov: vask(s.behov), beslutninger: beslutninger(s), oppfolging: vask(s.oppfolging), faste: meds.filter((m) => m.type === "fast").length }) : null;
    const nokkel = data ? JSON.stringify(data) : "";
    if (nokkel === skriv.nokkel) return;
    clearTimeout(skrivTid);
    skriv = { nokkel, data, status: data ? "venter" : "", svar: null };
    if (data) skrivTid = setTimeout(skrivNotat, 1500);
  }
  function skrivNotat() {
    clearTimeout(skrivTid);
    const min = skriv;
    if (min.status !== "venter") return min.lofte;
    min.status = "skriver"; tegnSjekk();
    const tid = new Promise((ok) => setTimeout(() => ok({ ok: false, error: "Det tok for lang tid." }), 90000));
    min.lofte = Promise.race([chrome.runtime.sendMessage({ action: "flkLmgNotat", data: min.data }), tid])
      .catch((e) => ({ ok: false, error: (e && e.message) || String(e) }))
      .then((r) => {
        if (min !== skriv) return; // svarene er endret i mellomtiden
        if (r && r.ok) { min.svar = { behov: r.behov, vurdering: r.vurdering, oppfolging: r.oppfolging }; min.status = "klar"; }
        else { min.status = "feilet"; min.feil = (r && r.error) || "Ukjent feil."; }
        tegnNotat();
      });
    return min.lofte;
  }
  // Bare standardvalg sendes fra «Konsultert»: fritekst der kan være navn på pårørende.
  function sjekkTekst() {
    const s = tilstand();
    s.ansvarlig = "";
    s.konsultert = krysset("konsultert").concat($("konsultertAnnet").value.trim() ? "andre" : []);
    return vask(K.samlet(s, skriv.svar));
  }
  // Det legen har bestemt, som gjennomlesingen sammenligner notatet med.
  const fasit = (s) => beslutninger(s).map((b) => b.valg + ": " + b.tekst + (b.grunner.length ? " Begrunnelse: " + b.grunner.join(", ") + "." : "")).concat("Oppfølging: " + (vask(s.oppfolging) || "(tom)")).join("\n");
  // Når notatet er skrevet, leser Claude det samlet. Det krever ingen klikk og
  // hindrer aldri kopiering.
  function planSjekk(klar) {
    clearTimeout(sjekkTid);
    const tekst = klar ? sjekkTekst() : "";
    if (tekst === sjekk.tekst) return;
    sjekk = { tekst, status: "", funn: [] };
    if (tekst) sjekkTid = setTimeout(lesGjennom, 500);
  }
  async function lesGjennom() {
    const min = sjekk;
    min.status = "leser"; tegnSjekk();
    let r;
    try { r = await chrome.runtime.sendMessage({ action: "flkLmgSjekk", data: { notat: min.tekst, beslutninger: fasit(tilstand()), legemidler: meds.map((m) => [m.navn, m.styrke].filter(Boolean).join(" ") + " (" + m.type + ")") } }); }
    catch (e) { r = null; }
    if (min !== sjekk) return; // notatet er endret i mellomtiden
    min.status = r && r.ok ? "lest" : "feilet";
    min.funn = (r && r.ok && r.funn) || [];
    tegnSjekk();
  }
  // Stedet i skjemaet teksten kommer fra. Bare når den står nøyaktig ett sted.
  function rettested(fra) {
    if (!fra || fra.length < 4) return null;
    // Har legen rettet notatet selv, rettes teksten der den står.
    if (rettet()) return $("notat").value.split(fra).length === 2 ? (til) => { $("notat").value = $("notat").value.replace(fra, () => til); sjekk.funn = sjekk.funn.filter((f) => f.fra !== fra); } : null;
    if (skriv.svar) {
      const felt = [[skriv.svar, "behov"]].concat(skriv.svar.vurdering.map((v) => [v, "tekst"]), skriv.svar.oppfolging.flatMap((o) => [[o, "naar"], [o, "hva"]]));
      const treff = felt.filter(([o, f]) => o[f].includes(fra));
      if (treff.length === 1 && treff[0][0][treff[0][1]].split(fra).length === 2) { const [o, f] = treff[0]; return (til) => { o[f] = o[f].replace(fra, () => til); }; }
      if (treff.length) return null;
    }
    const steder = [];
    for (const t of tiltak) if (t.valg && t.valg !== "nei" && t.tekst.includes(fra)) steder.push((til) => {
      t.tekst = t.tekst.replace(fra, () => til);
      if (t.tekster) t.tekster[t.valg] = t.tekst;
    });
    for (const id of ["behov", "oppfolging"]) if ($(id).value.includes(fra)) steder.push((til) => {
      // Oppfølging bygges fra forslagene; rett den der, så den fortsatt følger valgene.
      const felt = { utfores: "oppfolging", uendret: "oppfolgingUendret" };
      const kilde = id === "oppfolging" && !oppfEgen && tiltak.find((t) => (t[felt[t.valg]] || "").includes(fra));
      if (kilde) { kilde[felt[kilde.valg]] = kilde[felt[kilde.valg]].replace(fra, () => til); tegnOppfolging(); return; }
      $(id).value = $(id).value.replace(fra, () => til);
      if (id === "behov") behovForslag = false; else oppfEgen = true;
    });
    return steder.length === 1 ? steder[0] : null;
  }
  let sistKort = [], sistSkurrer = 0;
  function tegnSjekk(kort, skurrer) {
    if (kort) { sistKort = kort; sistSkurrer = skurrer; }
    const n = sistSkurrer + sjekk.funn.length;
    const slutt = /venter|skriver/.test(skriv.status) ? " · Claude skriver notatet …" : n ? " · " + n + " ting å se på" : sjekk.status === "leser" ? " · leses gjennom …"
      : sjekk.status === "lest" ? " · ingen merknader" : sjekk.status === "feilet" ? " · ikke lest gjennom" : "";
    $("gjenstar").textContent = sistKort.length ? "Gjenstår: " + sistKort.join(", ") : "Klar til å kopieres" + slutt;
    $("sjekk").replaceChildren(...sjekk.funn.map((f) => {
      const b = boks(f.problem, "feil");
      const rett = f.til && f.til !== f.fra && rettested(f.fra);
      if (rett) {
        b.append(el("p", "funn", "Forslag: " + f.til));
        const k = el("button", "lett", "Rett"); k.type = "button";
        k.onclick = () => { rett(f.til); tegnTiltak(); tegnNotat(); };
        b.append(k);
      }
      return b;
    }));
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
  function tegnFest() { tegnIx(); synk(); tegnNotat(); }

  /* ---------- Claude ---------- */
  // Pasientnavn og fødselsnummer fjernes fra fritekst før noe sendes.
  function vask(v) {
    let t = K.utenFnr(v);
    for (const d of pasient.split(/[\s,]+/).filter((x) => x.length > 2)) {
      t = t.replace(new RegExp("(^|[^\\p{L}])" + d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}])", "giu"), "$1[navn]");
    }
    return t;
  }
  async function ki() {
    if (!meds.length) { $("kiStatus").replaceChildren(boks("Hent eller legg inn legemidler først.", "feil")); return; }
    if ($("ki").disabled) return;
    const min = runde;
    $("ki").disabled = true;
    // Første gang må interaksjonsdataene lastes ned før listen kan sjekkes.
    if (!fest) {
      $("kiStatus").replaceChildren(boks("Venter på interaksjonsdata …"));
      await oppdaterFest();
      if (min !== runde) return;
    }
    $("kiStatus").replaceChildren(boks("Claude vurderer listen …"));
    const s = tilstand();
    // Bare disse feltene sendes. Pasientnavnet er ikke med, og navnet fjernes
    // fra fritekst hvis det står der.
    const data = {
      legemidler: meds.map((m) => ({ navn: m.navn, form: m.form, styrke: m.styrke, dosering: vask(m.dose), bruksomrade: vask(m.bruk), type: m.type })),
      interaksjoner: ix.funn.map((f) => ({ a: f.a, b: f.b, grad: GRAD[f.grad] || "", konsekvens: f.konsekvens })),
      ikkeSjekket: ix.ikkeSjekket.concat(ix.ikkeVurdert),
      avgjort: tiltak.filter((t) => t.valg && t.tekst.trim()).map((t) => VALG.find(([v]) => v === t.valg)[1] + ": " + vask(t.tekst))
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
      funn: f.funn, begrunnelse: f.begrunnelse, tekst: f.tiltak, risiko: f.risiko, oppfolging: f.oppfolging, oppfolgingUendret: f.oppfolgingUendret, gjelder: f.gjelder, valg: "", grunner: [],
      tekster: { utfores: f.tiltak, senere: f.senere || f.tiltak, uendret: f.uendret || (f.legemidler.join(" + ") || f.funn) + ": beholdes uendret." }
    })));
    if (r.behov && (behovForslag || !$("behov").value.trim())) {
      behovGrunnlag = r.behov.trim();
      behovForslag = true;
    }
    const ut = [boks(r.forslag.length ? r.forslag.length + " forslag. Ta stilling til hvert av dem." : "Claude hadde ingen forslag.")];
    $("kiMangler").replaceChildren();
    if (r.mangler.length) $("kiMangler").append(boks("Sjekk gjerne i journalen: " + r.mangler.join("; ") + ".", "varsel"));
    $("kiStatus").replaceChildren(...ut);
    tegnTiltak(); tegnBehov(); tegnNotat();
  }

  /* ---------- ingen endringer ----------
   * Ett klikk: henter ved behov, Claude skriver vurderingen, og notatet kopieres. */
  let ferdig = null; // { nokkel, sted } når notatet uten endringer vises
  const grunnlag = () => {
    const s = tilstand();
    const d = { legemidler: meds.map((m) => ({ navn: m.navn, form: m.form, styrke: m.styrke, dosering: vask(m.dose), bruksomrade: vask(m.bruk), type: m.type })) };
    for (const f of ["alder", "kjonn", "blodtrykk", "egfr", "prover", "sykdommer", "plager", "maal"]) d[f] = vask(s[f]);
    return d;
  };
  const nokkel = () => JSON.stringify([grunnlag(), $("sted").value, krysset("konsultert"), $("konsultertAnnet").value, krysset("kilder")]);
  function lukkFerdig() {
    ferdig = null;
    document.body.classList.remove("ferdig");
    $("ferdigDel").hidden = true;
    $("ferdig").value = "";
    $("ferdigStatus").replaceChildren(); $("ferdigVarsler").replaceChildren();
  }
  async function ingenEndringer() {
    if ($("ingen").disabled) return;
    $("ingen").disabled = true;
    // Er journalen byttet siden sist, må den nye pasienten hentes først.
    const annen = meds.length && await annenPasient();
    $("ingen").disabled = false;
    if (!meds.length || annen) return hent(skrivUendret);
    return skrivUendret();
  }
  async function skrivUendret() {
    if (!meds.length || $("ingen").disabled) return;
    const min = runde;
    lukkFerdig();
    $("ingen").disabled = true;
    const status = (...b) => $("ferdigStatus").replaceChildren(...b);
    if (!fest) { status(boks("Venter på interaksjonsdata …")); await oppdaterFest(); if (min !== runde) return; }
    status(boks("Claude skriver notatet …"));
    const mitt = { nokkel: nokkel() };
    const s = tilstand();
    const data = grunnlag();
    data.uendret = true;
    data.interaksjoner = tilClaude(s);
    data.ikkeSjekket = ix.ikkeSjekket.concat(ix.ikkeVurdert);
    // Det legen alt har svart, og risikoene Claude har funnet, skal være med videre.
    data.risikoer = tiltak.filter((t) => t.kategori && t.valg !== "nei").map((t) => vask(t.risiko || t.funn || "")).filter(Boolean);
    data.avgjort = tiltak.filter((t) => t.valg === "uendret").map((t) => vask(t.tekst) + (t.grunner.length ? " Legens begrunnelse: " + t.grunner.join(", ") + "." : ""));
    let r;
    try { r = await chrome.runtime.sendMessage({ action: "flkLmgNotat", data }); }
    catch (e) { r = { ok: false, error: (e && e.message) || String(e) }; }
    if (min !== runde) return; // pasienten er byttet i mellomtiden
    $("ingen").disabled = false;
    if (!r || !r.ok) { status(boks((r && r.error) || "Ukjent feil.", "feil")); return; }

    const n = Object.assign({}, s, {
      bekreft: true, samstemt: true, ingenTiltak: false, bestilt: false, vurdert: VURDERT.filter(dekning), skrives: true, friOppfolging: true,
      andreVurdert: ingenAndre(s) || s.andreVurdert, behov: r.behov, oppfolging: K.samletOppfolging(r),
      tiltak: meds.map((m) => ({ valg: "uendret", gjelder: "legemiddel", legemidler: [m.navn], tekst: "", grunner: [] }))
    });
    ferdig = mitt;
    document.body.classList.add("ferdig");
    $("ferdigDel").hidden = false;
    $("ferdig").value = K.samlet(n, r);
    const kilde = JSON.stringify(data) + " " + meds.filter((m) => m.type === "fast").length + " " + meds.length;
    const ut = r.frarades.map((x) => boks("Vurder endring likevel: " + x, "feil"))
      .concat(Array.from(new Set(K.krav(n).skurrer.concat(K.kontrollSamlet(n, r, kilde)))).map((x) => boks(x, "feil")));
    if (K.trengerAndre(n)) ut.push(andreBoks(() => {
      $("ferdig").value = $("ferdig").value.replace(/^Konsultert: .*$/m, (l) => l + ". Det er vurdert som ikke nødvendig å innhente opplysninger fra andre");
      kopier("ferdig", "ferdigStatus");
    }));
    if (r.mangler.length) ut.push(boks("Sjekk gjerne i journalen: " + r.mangler.join("; ") + ". Skal det med i notatet, fyll det ut under Pasientopplysninger og trykk på knappen igjen.", "varsel"));
    K.krav(n).varsler.forEach((x) => ut.push(boks(x, "varsel")));
    $("ferdigVarsler").replaceChildren(...ut);
    await kopier("ferdig", "ferdigStatus");
    if (ferdig !== mitt) return;

    // Gjennomlesing til slutt, uten legens navn og navn på andre konsulterte.
    const uten = vask(K.samlet(Object.assign({}, n, { ansvarlig: "", konsultert: krysset("konsultert").concat($("konsultertAnnet").value.trim() ? "andre" : []) }), r));
    const linje = el("p", "hint", "Claude leser gjennom notatet …");
    $("ferdigVarsler").append(linje);
    const q = await chrome.runtime.sendMessage({ action: "flkLmgSjekk", data: { notat: uten, legemidler: meds.map((m) => m.navn + " (" + m.type + ")") } }).catch(() => null);
    if (ferdig !== mitt) return;
    linje.textContent = !q || !q.ok ? "Gjennomlesingen feilet. Les notatet ekstra nøye." : q.funn.length ? "" : "Gjennomlest uten merknader.";
    for (const f of (q && q.ok && q.funn) || []) {
      const b = boks(f.problem, "feil");
      if (f.til && f.fra.length > 3 && $("ferdig").value.split(f.fra).length === 2) {
        b.append(el("p", "funn", "Forslag: " + f.til));
        const k = el("button", "lett", "Rett og kopier"); k.type = "button";
        k.onclick = () => { $("ferdig").value = $("ferdig").value.replace(f.fra, () => f.til); b.remove(); kopier("ferdig", "ferdigStatus"); };
        b.append(k);
      }
      linje.before(b);
    }
  }
  function andreBoks(klikk) {
    const b = boks("Pasienten har nedsatt kognisjon, og bare pasienten er konsultert. Har du snakket med pårørende eller hjemmesykepleien, før det opp under Konsultert.", "feil");
    const kn = el("button", "lett", "Ikke nødvendig å spørre andre"); kn.type = "button";
    kn.onclick = () => { b.remove(); klikk(); };
    b.append(el("div")); b.lastChild.append(kn);
    return b;
  }

  /* ---------- kopiere ---------- */
  // Navnet på pasienten som er åpen nå, hvis det er en annen enn gjennomgangen gjelder.
  async function annenPasient() {
    let annen = "";
    if (pasient) {
      try {
        // Pasientlinjen øverst viser hvem som er valgt nå. Mangler den, brukes SFM.
        const r = await lesFane();
        let navn = r.map((x) => x.hode && x.hode.navn).filter(Boolean);
        if (!navn.length) navn = r.map((x) => x.liste && x.liste.pasient).filter(Boolean);
        if (navn.length && !navn.some((n) => K.sammeNavn(n, pasient))) annen = navn[0];
      } catch (e) { /* fanen er byttet; da er det ingenting å sammenligne med */ }
    }
    return annen;
  }
  async function kopier(felt = "notat", status = "kopiStatus") {
    // Er Claude ikke ferdig med notatet, kopieres det straks det er klart.
    if (felt === "notat" && !rettet() && /venter|skriver/.test(skriv.status)) {
      if (kopierer) return;
      const min = runde;
      kopierer = true;
      $("kopiStatus").replaceChildren(boks("Claude skriver notatet. Det kopieres når det er klart …"));
      try { while (min === runde && !rettet() && /venter|skriver/.test(skriv.status)) await skrivNotat(); } finally { kopierer = false; }
      if (min !== runde) return;
    }
    const annen = await annenPasient();
    const st = $(status);
    try {
      $(felt).select();
      if (!document.execCommand("copy")) await navigator.clipboard.writeText($(felt).value);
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
    auto = !!(settings && settings.lmgAuto);
    avsender = (settings && settings.senderName) || "";
    if (!$("ansvarlig").value) $("ansvarlig").value = avsender;
    $("av").hidden = paa;
    $("alt").hidden = !paa;
    if (paa) { $("tilgang").hidden = await harTilgang(); tegnNotat(); oppdaterFest(); }
  }

  kryssliste("konsultert", KONSULTERT);
  kryssliste("kilder", KILDER);
  kryssliste("vurdert", VURDERT);
  for (const [n, sted] of STEDER) {
    const b = el("button", "lett", n); b.type = "button";
    b.onclick = () => {
      $("sted").value = sted;
      // Ved reseptfornyelse er pasienten ikke med; da oppgis kildene i stedet.
      $("konsultert").querySelector('input[value="pasienten"]').checked = sted !== RESEPT;
      $("kilder").querySelectorAll("input").forEach((i) => { i.checked = sted === RESEPT; });
      synk(); tegnTiltak(); tegnNotat();
    };
    $("steder").append(b);
  }
  $("bestilt").onchange = () => { bestiltFor = $("bestilt").checked ? $("oppfolging").value : ""; };
  $("bekreft").onchange = () => {
    const paa = $("bekreft").checked;
    $("samstemt").checked = paa;
    bekreftetUtenAndre = paa && ingenAndre(tilstand());
    $("vurdert").querySelectorAll("input").forEach((i) => { i.checked = paa && dekning(i.value); });
  };
  $("behov").addEventListener("input", () => { behovForslag = false; });
  $("oppfolging").addEventListener("input", () => { oppfEgen = true; });
  $("alleFaste").onclick = () => { meds.forEach((m) => { if (m.type === "ukjent") m.type = "fast"; }); tegnMeds(); tegnNotat(); };
  $("hentVurder").onclick = () => hent(true);
  $("hent").onclick = () => hent(false);
  $("tom").onclick = tom;
  $("ki").onclick = ki;
  $("kopier").onclick = () => kopier();
  $("ingen").onclick = ingenEndringer;
  $("ferdigKopier").onclick = () => kopier("ferdig", "ferdigStatus");
  $("ferdigLukk").onclick = () => { lukkFerdig(); tegnNotat(); };
  $("tilInnst").onclick = () => chrome.runtime.openOptionsPage();
  $("giTilgang").onclick = async () => {
    if (await chrome.permissions.request(TILGANG)) { $("tilgang").hidden = true; oppdaterFest(); hent(false); }
  };
  $("limLegg").onclick = () => {
    meds = meds.concat(K.tolkLinjer($("limTekst").value));
    $("limTekst").value = "";
    tegnAlt();
  };
  $("nyttTiltak").onclick = () => { tiltak.push({ tekst: "", valg: "utfores" }); tegnTiltak(); tegnNotat(); $("tiltak").lastChild.querySelector("textarea").focus(); };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!e.repeat) ferdig ? kopier("ferdig", "ferdigStatus") : kopier(); return; }
    if (ferdig) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || !/^[1-4a-d]$/i.test(e.key)) return;
    if (e.target.matches("textarea, select, input:not([type=checkbox])")) return;
    if (/[a-d]/i.test(e.key)) {
      const g = sistUendret && grunnerFor(sistUendret).find(([tast]) => tast === e.key.toUpperCase());
      if (g && tiltak.includes(sistUendret) && !(g[1] === K.SAMTALE && utenPasient())) { e.preventDefault(); grunn(sistUendret, g[1]); }
      return;
    }
    const t = tiltak[neste()];
    if (t && !t.kategori && VALG[e.key - 1][0] === "uendret") return;
    if (t) { e.preventDefault(); velg(t, VALG[e.key - 1][0]); }
  });
  // Panelet var alt åpent da legen trykket Alt+M, f.eks. etter pasientbytte.
  chrome.runtime.onMessage.addListener((m) => {
    if (!m || m.action !== "flkLmgAapnet") return;
    chrome.windows.getCurrent().then((w) => { if (w.id === m.vindu) startSelv(); });
  });
  async function startSelv() {
    if (auto && !$("alt").hidden && await harTilgang()) hent(true, true);
  }
  ["egfr", "prover"].forEach((f) => $(f).addEventListener("input", synk));
  FELT.forEach((f) => $(f).addEventListener("input", tegnNotat));
  document.querySelector("main").addEventListener("change", (e) => { if (e.target.closest("#konsultert, #kilder")) { andreAvklart = ""; synk(); tegnTiltak(); tegnNotat(); } else if (e.target.closest("#vurdert") || KRYSS.includes(e.target.id)) tegnNotat(); });
  chrome.storage.onChanged.addListener((c, omr) => { if (omr === "sync" && c.settings) innstillinger(); });

  (async () => {
    await innstillinger();
    standard();
    tegnAlt();
    startSelv();
  })();
})();
