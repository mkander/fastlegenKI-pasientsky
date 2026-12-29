/* lmg-kjerne.js — ren logikk for legemiddelgjennomgang, uten sidetilgang:
 * samle det rammene leverte, slå opp interaksjoner i FEST-utdraget, sjekke
 * kravene til takst 2ld og bygge journalnotatet. Brukes av lmg.js og testene. */
(function (root) {
  "use strict";
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const norm = (s) => clean(s).toLowerCase();

  /* ---------- samle resultatet fra rammene ---------- */
  const forste = (navn) => (norm(navn).match(/[a-zæøåäöü]{4,}/) || [""])[0];

  // resultater: [{ liste, notat }] fra lmg-les.js, én per ramme.
  // Finnes flere ulike lister eller notater, er kanskje flere journaler åpne.
  // Da returneres { valg } eller { feil } i stedet for å gjette.
  function samle(resultater, valgt) {
    const r = (resultater || []).filter(Boolean);
    const unik = (arr) => arr.filter((x, i) => arr.findIndex((y) => JSON.stringify(y) === JSON.stringify(x)) === i);
    const sfm = unik(r.map((x) => x.liste).filter((l) => l && l.kilde === "sfm"));
    const ov = unik(r.map((x) => x.liste).filter((l) => l && l.kilde === "oversikt"));
    const notater = unik(r.map((x) => x.notat).filter(Boolean));
    if (!sfm.length && !ov.length && !notater.length) return { feil: "Fant verken legemiddelliste eller Klinikk notat. Åpne pasientens journal i PasientSky-fanen og prøv igjen." };

    const lister = sfm.length ? sfm : ov;
    if (lister.length > 1 && valgt == null) {
      return { valg: lister.map((l, i) => ({ i, tekst: (l.pasient || "Ukjent navn") + " – " + l.items.length + " legemidler" })) };
    }
    const liste = lister.length ? lister[valgt || 0] : null;
    const varsler = [];
    let notat = notater.length === 1 ? notater[0] : "";
    if (notater.length > 1) varsler.push("Flere Klinikk notat er åpne. Ingen av dem er hentet. Lukk de andre journalene, eller lim inn selv.");
    if (lister.length > 1 && notat) {
      notat = "";
      varsler.push("Flere journaler er åpne, så Klinikk notat er ikke hentet.");
    }
    if (liste) {
      if (liste.hoppet) varsler.push(liste.hoppet + " rad(er) kunne ikke leses. Sammenlign med listen i PasientSky.");
      if (liste.antallIFane != null && liste.antallIFane !== liste.items.length) {
        varsler.push("Fanen i forskrivningsmodulen viser " + liste.antallIFane + ", men " + liste.items.length + " ble hentet. Sammenlign listene.");
      }
      if (liste.kilde === "oversikt") varsler.push("Hentet fra oversikten ved Klinikk notat, som ikke viser hva som er fast. Velg type for hvert legemiddel, eller åpne forskrivningsmodulen og hent på nytt.");
      // Notatet står uten pasientnavn. Legemiddeloversikten i samme ramme
      // sammenlignes derfor med SFM-listen for å oppdage to ulike pasienter.
      if (liste.kilde === "sfm" && notat) {
        const ovN = r.filter((x) => x.notat && x.liste).map((x) => x.liste)[0];
        if (ovN) {
          const kjent = new Set(liste.items.map((m) => forste(m.navn)));
          const treff = ovN.items.filter((m) => kjent.has(forste(m.navn))).length;
          if (treff < ovN.items.length / 2) {
            notat = "";
            varsler.push("Forskrivningsmodulen og journalen ser ut til å vise ulike pasienter. Klinikk notat er ikke hentet.");
          }
        } else varsler.push("Kontroller at Klinikk notat hører til samme pasient.");
      }
    } else varsler.push("Fant ikke legemiddellisten. Bare Klinikk notat er hentet.");
    return { liste, notat, varsler };
  }

  /* ---------- innlimt tekst: én linje per legemiddel ---------- */
  function tolkLinjer(t) {
    let type = "ukjent";
    const out = [];
    for (const raw of String(t || "").split(/\r?\n/)) {
      const l = clean(raw.replace(/^[\s•*\-–]+/, ""));
      if (!l) continue;
      const hode = /^(faste?|ved behov|behov|kur(er)?)( (medisiner|legemidler))?:?$/i.exec(l);
      if (hode) { type = /^fast/i.test(l) ? "fast" : /behov/i.test(l) ? "behov" : "kur"; continue; }
      out.push({ navn: l, form: "", styrke: "", bruk: "", dose: "", type, aktiv: true, sfmVarsel: false });
    }
    return out;
  }

  // Fjern fødselsnummer (11 sifre, ev. med mellomrom) før noe sendes.
  const utenFnr = (s) => String(s || "").replace(/(^|\D)\d{6}[ .-]?\d{5}(?!\d)/g, "$1[fjernet]");

  /* ---------- interaksjoner (FEST) ----------
   * data = { dato, stoffer: {navn: [atc]}, varer: {navn: [atc]},
   *          regler: [{ g: 1–4, a: [atc], b: [atc], n, k, h, s }] }
   * g: 1 bør unngås, 2 forholdsregler, 3 ingen tiltak nødvendig (se lag_fest.py). */
  const SALT = /(natrium|kalium|kalsium|magnesium|hydroklorid|klorid|dihydrat|monohydrat|suksinat|tartrat|maleat|mesilat|besilat|fumarat|fosfat|sulfat|acetat|sitrat|bromid|hydrobromid|trihydrat|heminydrat|hemihydrat)+$/;

  function finnAtc(navn, data) {
    const t = norm(navn);
    const hit = new Set();
    const legg = (l) => (l || []).forEach((a) => hit.add(a));
    const ukjent = [];
    for (const del of t.split(/[,()+/]| og /).map(clean).filter((d) => /[a-zæøå]{3,}/.test(d))) {
      const ord = del.split(" ");
      let funnet = false;
      for (let n = ord.length; n > 0 && !funnet; n--) {
        const kand = ord.slice(0, n).join(" ");
        for (const k of [kand, kand.replace(SALT, "")]) {
          const l = k.length > 2 && (own(data.stoffer, k) || own(data.varer, k));
          if (l) { legg(l); funnet = true; break; }
        }
      }
      if (!funnet) ukjent.push(del);
    }
    return { atc: Array.from(hit), ukjent };
  }
  const own = (o, k) => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null);

  function interaksjoner(meds, data) {
    if (!data || !data.regler) return { tilgjengelig: false, funn: [], ikkeSjekket: meds.map((m) => m.navn) };
    const opp = meds.map((m) => ({ m, r: finnAtc(m.navn, data) }));
    const ikkeSjekket = opp.filter((o) => !o.r.atc.length).map((o) => o.m.navn);
    const har = (atc, liste) => atc.some((x) => liste.some((y) => x === y || (y.length < 7 && x.indexOf(y) === 0)));
    const funn = [];
    for (let i = 0; i < opp.length; i++) {
      for (let j = i + 1; j < opp.length; j++) {
        const A = opp[i].r.atc, B = opp[j].r.atc;
        if (!A.length || !B.length) continue;
        const best = {};
        for (const g of data.regler) {
          if ((har(A, g.a) && har(B, g.b)) || (har(A, g.b) && har(B, g.a))) {
            const k = g.k + "|" + g.h;
            if (!best[k]) best[k] = { a: opp[i].m.navn, b: opp[j].m.navn, grad: g.g, konsekvens: g.k, handtering: g.h, situasjon: g.s || "" };
          }
        }
        funn.push(...Object.values(best));
      }
    }
    funn.sort((x, y) => x.grad - y.grad);
    return { tilgjengelig: true, dato: data.dato, funn, ikkeSjekket };
  }

  /* ---------- krav og takst ---------- */
  function krav(s) {
    const mangler = [];
    if (!clean(s.behov)) mangler.push("Vurdering av behov");
    if (!s.konsultert.length) mangler.push("Hvem som er konsultert");
    const utfores = s.tiltak.filter((t) => t.valg === "utfores");
    if (!utfores.length && !s.ingenTiltak) mangler.push("Iverksatte tiltak (eller kryss av for at ingen endring er nødvendig)");
    const varsler = [];
    const faste = s.meds.filter((m) => m.type === "fast").length;
    const ukjent = s.meds.filter((m) => m.type === "ukjent").length;
    if (faste < 4) varsler.push("Takst 2ld krever minst 4 legemidler i langvarig behandling. " + faste + " er merket som faste" + (ukjent ? ", " + ukjent + " mangler type" : "") + ".");
    if (utfores.length && s.ingenTiltak) varsler.push("Du har både valgt tiltak og krysset av for at ingen endring er nødvendig.");
    const uvalgt = s.tiltak.filter((t) => !t.valg).length;
    if (uvalgt) varsler.push(uvalgt + " forslag er ikke tatt stilling til. De blir ikke med i notatet.");
    if (!s.samstemt) varsler.push("Legemiddellisten er ikke merket som samstemt.");
    return { mangler, varsler };
  }

  /* ---------- journalnotat ----------
   * Bygges bare av det legen har fylt ut eller valgt. Tomme felt utelates. */
  function notat(s) {
    const L = [];
    const linje = (n, v) => { if (clean(v)) L.push(n + ": " + clean(v)); };
    L.push("Legemiddelgjennomgang (LMG)");
    linje("Behov", s.behov);
    const antall = (t) => s.meds.filter((m) => m.type === t).length;
    linje("Gjennomført", s.sted);
    linje("Konsultert", s.konsultert.join(", "));
    const g = [];
    if (s.meds.length) {
      const d = [["fast", "faste"], ["behov", "ved behov"], ["kur", "kur"], ["ukjent", "uten angitt type"]]
        .filter(([k]) => antall(k)).map(([k, n]) => antall(k) + " " + n);
      g.push(s.meds.length + " legemidler (" + d.join(", ") + ")");
    }
    if (s.samstemt) g.push("legemiddellisten er samstemt");
    if (clean(s.blodtrykk)) g.push("BT " + clean(s.blodtrykk));
    if (clean(s.egfr)) g.push("eGFR " + clean(s.egfr));
    if (clean(s.prover)) g.push(clean(s.prover));
    linje("Grunnlag", g.join(", "));
    linje("Aktuelle plager", s.plager);
    linje("Vurdert", s.vurdert.join(", "));
    linje("Pasientens mål", s.maal);
    linje("Beslutningsstøtte", s.stotte.join(", "));
    const ix = s.interaksjoner.filter((i) => i.med);
    if (ix.length) { L.push("Interaksjoner:"); ix.forEach((i) => L.push("- " + clean(i.tekst))); }
    const utf = s.tiltak.filter((t) => t.valg === "utfores" && clean(t.tekst));
    if (utf.length) { L.push("Tiltak (prioritert):"); utf.forEach((t, i) => L.push(i + 1 + ". " + clean(t.tekst))); }
    else if (s.ingenTiltak) L.push("Tiltak: Ingen endring nødvendig etter gjennomgangen.");
    const sen = s.tiltak.filter((t) => t.valg === "senere" && clean(t.tekst));
    if (sen.length) { L.push("Vurderes senere:"); sen.forEach((t) => L.push("- " + clean(t.tekst))); }
    linje("Oppfølging", s.oppfolging);
    linje("Ansvarlig", s.ansvarlig);
    if (s.listeOppdatert) L.push("Oppdatert legemiddelliste er gitt til pasienten og andre som trenger den.");
    return L.join("\n");
  }

  const api = { samle, tolkLinjer, utenFnr, finnAtc, interaksjoner, krav, notat };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.LMG = api;
})(typeof window !== "undefined" ? window : globalThis);
