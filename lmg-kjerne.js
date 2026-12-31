/* lmg-kjerne.js — ren logikk for legemiddelgjennomgang, uten sidetilgang:
 * samle det rammene leverte, slå opp interaksjoner i FEST-utdraget, sjekke
 * kravene til takst 2ld og bygge journalnotatet. Brukes av lmg.js og testene. */
(function (root) {
  "use strict";
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const norm = (s) => clean(s).toLowerCase();

  /* ---------- samle resultatet fra rammene ---------- */
  const forste = (navn) => (norm(navn).match(/[a-zæøåäöü]{4,}/) || [""])[0];

  // Samme person selv om rekkefølge, komma eller mellomnavn er ulikt?
  function sammeNavn(a, b) {
    const ord = (s) => norm(s).split(/[^\p{L}]+/u).filter((x) => x.length > 1);
    let x = ord(a), y = ord(b);
    if (x.length > y.length) [x, y] = [y, x];
    return x.length > 0 && (x.length > 1 || y.length === 1) && x.every((o) => y.includes(o));
  }

  // resultater: [{ liste, notat, hode }] fra lmg-les.js, én per ramme.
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

    // Pasientlinjen øverst i PasientSky gir navn, alder og kjønn. De brukes bare
    // når navnet er det samme som i forskrivningsmodulen.
    const hoder = unik(r.map((x) => x.hode).filter(Boolean));
    let hode = hoder.length === 1 ? hoder[0] : null;
    const navn = (liste && liste.pasient) || "";
    if (hode && navn && !sammeNavn(hode.navn, navn)) {
      varsler.push("PasientSky viser " + hode.navn + ", men forskrivningsmodulen viser " + navn + ". Alder, kjønn og Klinikk notat er ikke hentet.");
      hode = null;
      notat = "";
    }
    return { liste, notat, varsler, pasient: navn || (hode ? hode.navn : ""), alder: hode ? hode.alder : "", kjonn: hode ? hode.kjonn : "" };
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

  /* ---------- interaksjoner (FEST, se fest.js) ----------
   * g: 1 bør unngås, 2 forholdsregler bør tas, 3 ingen tiltak nødvendig. */

  const SALT = /(natrium|kalium|kalsium|magnesium|hydroklorid|dihydroklorid|hydrobromid|suksinat|tartrat|maleat|mesilat|besilat|fumarat|fosfat|sulfat|acetat|sitrat)$/;

  // SFM viser «Paracetamol, Kodein» eller «Preparat (Stoff, Stoff)», med form og
  // styrke i egne kolonner. FEST skriver «paracetamol/kodein tab 400 mg/30 mg».
  function finnAtc(m, data) {
    const navn = norm(m.navn);
    const form = norm(m.form);
    const styrke = norm(m.styrke).replace(/, (?=\d)/g, "/");
    const par = /^([^(]+?)\s*\((.+)\)$/.exec(navn);
    const stoffer = (par ? par[2] : navn).split(/\s*[,/]\s*(?!\d)|\s+og\s+/).map(clean).filter(Boolean);
    const kand = [];
    if (par) kand.push(par[1]);
    kand.push(stoffer.join("/"), stoffer.slice().reverse().join("/"), navn);
    const P = data.produkter;
    const med = (f) => Array.from(new Set(P.filter(f).map((p) => p[1])));
    // Flere enn fire mulige koder betyr at navnet er for vagt til å slås opp.
    const ok = (l) => l.length > 0 && l.length <= 4;

    let atc = [];
    const prov = (l) => { if (!atc.length && ok(l)) atc = l; };
    for (const k of kand) {
      const hel = [k, form, styrke].filter(Boolean).join(" ");
      prov(med((p) => p[0] === hel));
      if (form) prov(med((p) => p[0].startsWith(k + " " + form + " ")));
    }
    for (const k of kand) {
      prov(med((p) => p[0].startsWith(k + " ")));
    }
    // Saltnavn: «levotyroksin» og «levotyroksinnatrium» er samme virkestoff.
    for (const k of kand) {
      const uten = k.replace(SALT, "");
      if (uten.length > 5 && !/[ /]/.test(uten)) prov(med((p) => p[0].split(" ")[0].replace(SALT, "") === uten));
    }
    // Innlimt linje: dropp ord bakfra til noe passer.
    for (const k of kand) {
      const ord = k.split(" ");
      for (let n = ord.length - 1; n > 0 && !atc.length; n--) {
        const start = ord.slice(0, n).join(" ") + " ";
        if (start.length > 4) prov(med((p) => p[0].startsWith(start)));
      }
    }
    // Kombinasjon FEST ikke har som ett produkt: alle delene må være kjent.
    if (!atc.length && stoffer.length > 1) {
      const deler = stoffer.map((x) => med((p) => p[0].startsWith(x + " ")));
      if (deler.every(ok)) atc = Array.from(new Set(deler.flat()));
    }
    return { atc, koder: atc.concat(stoffer.map((x) => "n:" + x)) };
  }

  function interaksjoner(meds, data) {
    if (!data || !data.regler) return { tilgjengelig: false, funn: [], ikkeSjekket: meds.map((m) => m.navn), ikkeVurdert: [] };
    const iv = new Set(data.ikkeVurdert || []);
    const opp = meds.map((m) => ({ m, r: finnAtc(m, data) }));
    const kjent = opp.filter((o) => o.r.atc.length);
    const ikkeSjekket = opp.filter((o) => !o.r.atc.length).map((o) => o.m.navn);
    const ikkeVurdert = kjent.filter((o) => o.r.atc.every((a) => iv.has(a))).map((o) => o.m.navn);
    // Hvilke legemidler treffer hver side av hver regel? Listene i FEST er
    // komplette på alle ATC-nivåer, så kodene sammenlignes nøyaktig.
    const funn = [];
    const sett = new Set();
    for (const g of data.regler) {
      const A = new Set(g.a), B = new Set(g.b);
      const a = kjent.filter((o) => o.r.koder.some((x) => A.has(x)));
      if (!a.length) continue;
      const b = kjent.filter((o) => o.r.koder.some((x) => B.has(x)));
      for (const x of a) {
        for (const y of b) {
          if (x === y) continue;
          const i = meds.indexOf(x.m), j = meds.indexOf(y.m);
          const id = Math.min(i, j) + "|" + Math.max(i, j) + "|" + g.k + "|" + g.h;
          if (sett.has(id)) continue;
          sett.add(id);
          funn.push({ a: x.m.navn, b: y.m.navn, grad: g.g, konsekvens: g.k, handtering: g.h, situasjon: g.s });
        }
      }
    }
    funn.sort((x, y) => (x.grad || 9) - (y.grad || 9));
    return { tilgjengelig: true, dato: data.dato, funn, ikkeSjekket, ikkeVurdert };
  }

  /* ---------- krav og takst ---------- */
  // Har legen svart på alle forslag og beholdt behandlingen, er «ingen endring» svaret.
  const ingenEndring = (s) => s.tiltak.some((t) => t.valg === "uendret") && s.tiltak.every((t) => t.valg && t.valg !== "utfores");

  // Gjort ut fra kilder, uten at pasienten har vært med. Da skal notatet ikke gi inntrykk av noe annet.
  const utenPasient = (s) => !!(s.kilder || []).length && !s.konsultert.includes("pasienten");
  const SAMTALE = "pasientens ønske etter samtale";

  // Grunner legen kan velge når forslaget ikke gjennomføres. De må passe til det
  // forslaget gjelder: en prøve kan ikke «tåles godt».
  const EFFEKT = "god effekt og tåles godt";
  const GRUNNER = {
    legemiddel: ["nylig vurdert", EFFEKT, SAMTALE, "nytten vurderes som større enn risikoen"],
    nytt: ["nylig vurdert", "ikke tilstrekkelig indikasjon nå", SAMTALE, "risikoen vurderes som større enn nytten"],
    kontroll: ["tatt nylig", "ikke nødvendig nå", "følges opp av spesialist"]
  };
  const grunner = (t) => GRUNNER[t.gjelder] || GRUNNER.legemiddel;
  // Er pasienten ikke spurt, sier notatet hvor opplysningen kommer fra.
  const grunnTekst = (g, s) => (g === EFFEKT && utenPasient(s) ? g + " ut fra kildene" : g);

  // «Marevan (Warfarin) 2,5 mg», «Warfarin» og «Paracetamol, Kodein»/«paracetamol/kodein»:
  // samme legemiddel skrevet på ulike måter gir samme nøkkel.
  const virkestoff = (n) => {
    const p = clean(n).match(/\((\p{L}[^)]*)\)/u);
    return (p ? p[1] : clean(n)).toLowerCase().replace(/\s+[(\d].*$/, "").split(/\s*[,/+]\s*/).sort().join(",");
  };

  // Samme legemiddel med ulike svar, f.eks. både redusert og uendret.
  function motsigelser(tiltak) {
    const per = new Map();
    for (const t of tiltak) {
      if (!t.valg || t.valg === "nei" || (t.gjelder && t.gjelder !== "legemiddel")) continue;
      for (const n of t.legemidler || []) {
        const k = virkestoff(n);
        if (!per.has(k)) per.set(k, { navn: clean(n), valg: new Set() });
        per.get(k).valg.add(t.valg);
      }
    }
    return Array.from(per.values()).filter((x) => x.valg.size > 1).map((x) => x.navn);
  }
  const harTid = (t) => /\d|(?<!\p{L})(neste|innen|uker?|måned(er)?|år|årlig|årskontroll|våren|sommeren|høsten|vinteren)(?!\p{L})/iu.test(t.replace(/\d+([.,]\d+)?\s*(mg|g|mikrog|ml|ie|%)/gi, ""));

  const TALL = ["null", "ett", "to", "tre", "fire", "fem", "seks", "sju", "åtte", "ni", "ti", "elleve", "tolv"];
  // Løpende tekst kan bruke merkenavnet eller et av virkestoffene.
  const nevnt = (tekst, n) => clean(n).toLowerCase().split(/[,()/+]/).map((d) => d.trim().split(/\s/)[0]).some((d) => /^\p{L}{4,}/u.test(d) && tekst.includes(d));

  // Kan pasienten trolig ikke gi alle opplysningene selv, og er ingen andre
  // spurt, skal legen ta stilling til om det trengs (vilkår i takst 2ld).
  const trengerAndre = (s) => /demens|alzheimer|kognitiv\p{L}* (svikt|svekkelse)|(?<!\p{L})(mmse|moca)(?!\p{L})/iu.test(clean(s.behov) + " " + clean(s.sykdommer)) &&
    !!s.konsultert.length && s.konsultert.every((k) => k === "pasienten") && !s.andreVurdert;

  // Det som gjør at notatet ikke henger sammen. Tom liste når alt stemmer.
  // s.skrives: Claude skriver notatet samlet. Begrunnelser, interaksjoner og
  // legemidler i flere forslag kontrolleres da i den ferdige teksten.
  function skurrer(s) {
    const ut = [];
    const med = s.tiltak.filter((t) => t.valg && t.valg !== "nei" && clean(t.tekst));
    const utfores = med.filter((t) => t.valg === "utfores");
    const kort = (t) => "«" + (clean(t.tekst).length > 60 ? clean(t.tekst).slice(0, 57) + "…" : clean(t.tekst)) + "»";
    motsigelser(s.tiltak).forEach((n) => ut.push(n + " har fått ulike svar i to forslag. Rett det ene, så notatet ikke motsier seg selv."));
    const antall = new Map();
    for (const t of med) if (!t.gjelder || t.gjelder === "legemiddel") for (const l of (t.legemidler || [])) { const k = virkestoff(l); if (!antall.has(k)) antall.set(k, { navn: clean(l), i: new Set() }); antall.get(k).i.add(t); }
    for (const { navn, i } of antall.values()) if (!s.skrives && i.size > 1 && new Set(Array.from(i, (t) => t.valg)).size === 1) ut.push(navn + " står i " + i.size + " forslag. Samle det du vil ha med i ett, og utelat resten.");
    const uten = med.filter((t) => t.valg === "uendret" && t.kategori && !(t.grunner || []).length && !/begrunnelse|fordi/i.test(t.tekst));
    if (uten.length && !s.skrives) ut.push("Uten begrunnelse for at det ikke endres: " + uten.map((t) => (t.legemidler || []).join(" + ") || kort(t)).join("; ") + ". Velg en begrunnelse under forslaget, eller skriv den i teksten.");
    const alt = [s.behov].concat(med.map((t) => t.tekst)).map(clean).join(" ");
    if (clean(s.blodtrykk) && /ukjent blodtrykk/i.test(alt)) ut.push("Teksten sier at blodtrykket er ukjent, men det er fylt ut. Rett teksten.");
    if (clean(s.egfr) && /ukjent nyrefunksjon/i.test(alt)) ut.push("Teksten sier at nyrefunksjonen er ukjent, men eGFR er fylt ut. Rett teksten.");
    if (utfores.length && s.ingenTiltak) ut.push("Du har både valgt tiltak og krysset av for at ingen endring er nødvendig.");
    const alder = /^\d+$/.test(clean(s.alder)) && clean(s.alder);
    const iTekst = Array.from(clean(s.behov).matchAll(/(\d{2,3})[ -]år(?!\p{L}*\s+siden)/gu)).map((x) => x[1]);
    if (alder && iTekst.length && !iTekst.includes(alder)) ut.push("Alderen i behovet (" + iTekst[0] + " år) er en annen enn i pasientopplysningene (" + alder + " år).");
    const f = clean(s.behov).toLowerCase().match(/(\d+|\p{L}+) faste (legemid|medisin)/u);
    const n = f ? (/^\d/.test(f[1]) ? +f[1] : TALL.indexOf(f[1])) : -1;
    const faste = s.meds.filter((m) => m.type === "fast").length;
    if (n >= 0 && n !== faste) ut.push("Behovet sier " + f[1] + " faste legemidler, men " + faste + " er merket som faste i listen.");
    const tekster = med.map((t) => (clean(t.tekst) + " " + clean(t.risiko) + " " + (t.legemidler || []).join(" ")).toLowerCase());
    for (const i of s.interaksjoner || []) {
      if (s.skrives || !i.a || i.ok || !(i.grad <= 2)) continue;
      if (!tekster.some((t) => nevnt(t, i.a) && nevnt(t, i.b))) ut.push("Interaksjonen " + i.a + " + " + i.b + " er ikke besvart. Skriv den inn i et forslag, eller kryss av under Interaksjoner for at den er vurdert.");
    }
    for (const t of utfores) {
      if (/(?<!\p{L})(foreslår|foreslås|anbefaler|anbefales|bør)(?!\p{L})/iu.test(t.tekst)) ut.push(kort(t) + " er skrevet som et råd, ikke som noe som er bestemt.");
      else if (/(?<!\p{L})(hvis|dersom|eventuelt|evt|etter avsluttet|etter fullført)(?!\p{L})/iu.test(t.tekst)) ut.push(kort(t) + " er betinget. Skriv hva som gjelder nå, og når resten skjer.");
    }
    const utenTid = med.filter((t) => t.valg === "senere" && !harTid(t.tekst)).length;
    if (utenTid && !clean(s.oppfolging)) ut.push(utenTid + " punkt under «Vurderes senere» mangler tidspunkt. Skriv når under Oppfølging.");
    if (utenPasient(s) && s.tiltak.some((t) => t.valg === "uendret" && (t.grunner || []).includes(SAMTALE))) ut.push("Et forslag er begrunnet med samtale, men pasienten er ikke konsultert. Rett det ene.");
    return ut;
  }

  function krav(s) {
    const mangler = [];
    if (!clean(s.behov)) mangler.push("Vurdering av behov");
    if (!s.konsultert.length && !(s.kilder || []).length) mangler.push("Hvem som er konsultert");
    const utfores = s.tiltak.filter((t) => t.valg === "utfores");
    if (!utfores.length && !s.ingenTiltak && !ingenEndring(s)) mangler.push("Iverksatte tiltak (eller kryss av for at ingen endring er nødvendig)");
    const varsler = [];
    const faste = s.meds.filter((m) => m.type === "fast").length;
    const ukjent = s.meds.filter((m) => m.type === "ukjent").length;
    const feil = skurrer(s);
    if (faste < 4) feil.unshift("Takst 2ld krever minst 4 legemidler i langvarig behandling. " + faste + " er merket som faste" + (ukjent ? ", " + ukjent + " mangler type" : "") + ".");
    const uvalgt = s.tiltak.filter((t) => !t.valg).length;
    if (uvalgt) varsler.push(uvalgt + " forslag er ikke tatt stilling til. De blir ikke med i notatet, men risikoen kan stå i behovet.");
    if (s.meds.length && !s.sok.tilgjengelig) varsler.push("Interaksjoner er ikke sjekket i FEST. Det står derfor ikke noe søk i notatet.");
    // Bare opplysning til legen: et svar som mangler her, er oftest tatt, og skal ikke føre til nye prøver.
    if (s.bekreft && !s.vurdert.includes("nyrefunksjon")) varsler.push("Siste eGFR eller kreatinin er ikke fylt ut. Notatet sier derfor ikke at nyrefunksjonen er vurdert.");
    if (utfores.length && !clean(s.oppfolging)) varsler.push("Oppfølging er tom. Skal tiltakene følges opp, skriv hvordan og når.");
    if (!s.samstemt) varsler.push("Legemiddellisten er ikke merket som " + (utenPasient(s) ? "kontrollert." : "samstemt."));
    if (/hjemmebesøk|sykebesøk/i.test(s.sted || "")) varsler.push("Takst 2ld kan ikke brukes i forbindelse med sykebesøk.");
    if (utenPasient(s)) {
      if (!s.konsultert.length) varsler.push((s.andreVurdert ? "Ingen er konsultert." : "Ingen er konsultert. Kryss av bekreftelsen på nytt, så notatet sier at det ikke er nødvendig å innhente opplysninger fra andre.") + " Takst 2ld kan brukes uten pasienten til stede (merknad B8), men opplysninger fra hjemmesykepleie, pårørende eller spesialist skal innhentes når det er nødvendig. 1bd kan ikke kombineres med 2ld.");
      if (utfores.length) varsler.push("Pasienten er ikke med. Skriv under Oppfølging hvordan pasienten får vite om endringene.");
    }
    return { mangler, varsler, skurrer: feil };
  }

  // Påstander om pasienten som Claude ikke kan vite. De godtas bare når de
  // samme ordene står i det legen eller journalen har oppgitt.
  const PASTAND = [
    /pasienten (opplyser|sier|forteller|ønsker|oppgir|angir|beskriver|bekrefter|er (informert|enig|innforstått|spurt))/giu,
    /(pårørende|hjemmesykepleien?) (opplyser|sier|bekrefter|er (kontaktet|spurt|informert))/giu,
    /(?<!uviss |ukjent |manglende )(god|tilfredsstillende) effekt/giu, /(?<!ikke )(tåles|tolereres|tåler)(?!\p{L})/giu, /ingen (kjente )?bivirkninger/giu, /velregulert/giu,
    /(prøver|prøvene|kontroll|time|blodtrykket|kreatinin|egfr) (er|ble) (bestilt|tatt|målt|avtalt|satt opp)/giu
  ];
  function pastander(tekst, kilde) {
    const k = clean(kilde).toLowerCase();
    return Array.from(new Set(PASTAND.flatMap((r) => Array.from(tekst.matchAll(r), (m) => m[0])))).filter((x) => !k.includes(x.toLowerCase()));
  }

  /* ---------- kontroll av notatet Claude skriver ----------
   * Beslutningene er legens. Teksten skal ha dem med, og ikke noe annet. */
  const samletOppfolging = (t) => (t.oppfolging || []).filter((o) => clean(o.hva)).map((o) => (clean(o.naar) ? clean(o.naar) + ": " : "") + clean(o.hva).replace(/\.$/, "") + ".").join(" ");
  const ENDRES = /(?<!ikke )(?<!\p{L})(seponeres|reduseres|trappes|økes|byttes|stoppes|avsluttes|erstattes|halveres|startes|endres til)(?!\p{L})/iu;
  const BEHOLDES = /(?<!ikke )(?<!\p{L})(videreføres|beholdes|fortsetter|uendret)(?!\p{L})/iu;
  const PROVER = [["blodtrykk", /blodtrykk|(?<!\p{L})bt(?!\p{L})/iu], ["kreatinin/eGFR", /kreatinin|egfr|nyrefunksjon/i], ["kalium", /kalium|elektrolytt/i], ["natrium", /natrium|elektrolytt/i],
    ["HbA1c", /hba1c/i], ["ALAT", /alat(?!\p{L})|leverprøve/iu], ["INR", /(?<!\p{L})inr(?!\p{L})/iu], ["EKG", /(?<!\p{L})ekg(?!\p{L})/iu], ["vekt", /(?<!\p{L})vekt(?!\p{L})/iu], ["puls", /(?<!\p{L})puls(?!\p{L})/iu],
    ["B12", /b12/i], ["TSH", /(?<!\p{L})tsh(?!\p{L})/iu], ["hemoglobin", /hemoglobin|(?<!\p{L})hb(?!\p{L})/iu], ["lipider", /lipid|kolesterol(?!emi)|(?<!\p{L})ldl(?!\p{L})/iu], ["ferritin", /ferritin/i], ["kalsium", /kalsium/i]];
  // «to uker» og «2 uker» er det samme tidspunktet.
  const tider = (t) => new Set(Array.from(clean(t).toLowerCase().matchAll(/(\d+|\p{L}+)(?:[–-]\d+)? (dag|uke|måned|år)(?:er|e|r)?(?!\p{L})/gu), (m) => [/^\d/.test(m[1]) ? +m[1] : m[1] === "en" ? 1 : TALL.indexOf(m[1]), m[2]]).filter(([n]) => n > 0).map((x) => x.join(" ")));
  const tall = (t) => new Set(Array.from(clean(t).matchAll(/\d+(?:[.,]\d+)?/g), (m) => m[0].replace(",", ".")));

  function kontrollSamlet(s, t, kilde) {
    const ut = [];
    const vurd = t.vurdering || [];
    const tekster = vurd.map((v) => clean(v.tema) + ": " + clean(v.tekst));
    const vurdering = tekster.join("\n"), lav = vurdering.toLowerCase();
    const oppf = samletOppfolging(t);
    const alt = clean(t.behov) + "\n" + vurdering + "\n" + oppf;
    if (!clean(t.behov) || !vurd.length) ut.push("Notatet mangler behov eller vurdering. La Claude skrive det på nytt.");
    const med = s.tiltak.filter((x) => x.valg && x.valg !== "nei");
    const omtalt = (l) => nevnt(lav, l) || lav.includes(virkestoff(l));
    const erMed = (x) => !x.gjelder || x.gjelder === "legemiddel";

    // Er alt legen har bestemt, med? Tiltakslisten sier bare hva som endres, så også det skal begrunnes i vurderingen.
    const nr = new Set(vurd.flatMap((v) => v.beslutninger || []));
    const glemt = [];
    s.tiltak.forEach((x, i) => {
      if (!med.includes(x) || x.valg === "senere") return;
      const l = (x.legemidler || []).filter((n) => !omtalt(n));
      if (erMed(x) ? l.length : !nr.has(i + 1) && l.length) glemt.push(...l);
      else if (!(x.legemidler || []).length && !nr.has(i + 1)) glemt.push("«" + clean(x.tekst) + "»");
    });
    if (glemt.length) ut.push("Ikke omtalt i vurderingen: " + Array.from(new Set(glemt)).join("; ") + ".");
    const par = new Set();
    for (const i of s.interaksjoner || []) if (i.a && i.grad <= 2 && !tekster.some((x) => nevnt(x.toLowerCase(), i.a) && nevnt(x.toLowerCase(), i.b))) par.add(i.a + " + " + i.b);
    if (par.size) ut.push("Interaksjon som ikke er omtalt: " + Array.from(par).join("; ") + ".");

    // Sier teksten noe annet enn det legen har bestemt om et legemiddel?
    const navn = (valg) => med.filter((x) => erMed(x) && x.valg === valg).flatMap((x) => (x.legemidler || []).map((l) => ({ l, x })));
    const endret = navn("utfores"), likt = navn("uendret");
    const ledd = lav.split(/[.;,:\n]|(?<!\p{L})(?:mens|men)(?!\p{L})/u);
    for (const { l } of likt) if (!endret.some((e) => virkestoff(e.l) === virkestoff(l)) && ledd.some((d) => nevnt(d, l) && ENDRES.test(d) && !endret.some((e) => nevnt(d, e.l)))) ut.push("Teksten kan leses som at " + l + " endres, men du har valgt å beholde det.");
    for (const { l, x } of endret) if (!BEHOLDES.test(x.tekst) && !likt.some((e) => virkestoff(e.l) === virkestoff(l)) && ledd.some((d) => nevnt(d, l) && BEHOLDES.test(d) && !ENDRES.test(d) && !likt.some((e) => nevnt(d, e.l)))) ut.push("Teksten kan leses som at " + l + " beholdes, men du har valgt å endre det.");

    // Tall, tidspunkter og prøver skal finnes i det legen har bestemt eller oppgitt.
    const k = clean(kilde), fri = !!s.friOppfolging;
    const kt = tall(k);
    const nyeTall = Array.from(tall(fri ? clean(t.behov) + " " + vurdering : alt)).filter((x) => !kt.has(x) && !(TALL[+x] && new RegExp("(?<!\\p{L})" + TALL[+x] + "(?!\\p{L})", "iu").test(k)));
    if (nyeTall.length) ut.push("Tall som ikke står i grunnlaget: " + nyeTall.join(", ") + ".");
    if (fri) {
      if (!oppf) ut.push("Oppfølging er tom.");
      else if (!harTid(oppf)) ut.push("Oppfølgingen mangler tidspunkt.");
    } else {
      const plan = clean(s.oppfolging), bestemt = plan + " " + med.map((x) => clean(x.tekst)).join(" ");
      const a = tider(plan), b = tider(oppf), c = tider(bestemt);
      const borte = Array.from(a).filter((x) => !b.has(x)).concat(PROVER.filter(([, r]) => r.test(plan) && !r.test(oppf)).map(([n]) => n));
      const nye = Array.from(b).filter((x) => !c.has(x)).concat(PROVER.filter(([, r]) => r.test(oppf) && !r.test(bestemt)).map(([n]) => n));
      if (borte.length || (plan && !oppf)) ut.push("Mangler i Oppfølging: " + (borte.join(", ") || plan) + ".");
      if (nye.length || (oppf && !plan)) ut.push("Lagt til i Oppfølging uten at du har bestemt det: " + (nye.join(", ") || oppf) + ".");
    }

    // Vurderingen skal si hvorfor behandlingen fortsetter. Det som mangler, vises til legen i panelet.
    const negativ = /kan ikke (vurderes|bedømmes|avklares)|foreligger ikke|(?<!\p{L})mangler(?!\p{L})|(?<!\p{L})uten (egfr|kreatinin|blodtrykk|leverprøver|prøvesvar)/iu;
    const om = vurd.filter((v) => negativ.test(v.tekst)).map((v) => clean(v.tema));
    if (om.length) ut.push("Sier hva som mangler, i stedet for hva som er vurdert: " + om.join("; ") + ".");
    pastander(alt, k).forEach((p) => ut.push("Teksten sier «" + p + "», men det står ikke i grunnlaget. Kontroller at det stemmer, eller stryk det."));
    // Alder og antall faste kontrolleres også i teksten Claude skrev.
    return ut.concat(skurrer(Object.assign({}, s, { skrives: true, tiltak: [], interaksjoner: [], ingenTiltak: false, behov: clean(t.behov) + " " + vurdering, oppfolging: oppf + " " + med.map((x) => x.valg === "utfores" ? clean(x.tekst) : "").join(" ") })));
  }

  /* ---------- journalnotat ----------
   * Bygges av det legen har fylt ut, valgt eller latt stå. Tomme felt utelates. */
  const TITTEL = "Legemiddelgjennomgang (LMG)";
  function konsultertTekst(s) {
    const andre = s.andreVurdert ? ". Det er vurdert som ikke nødvendig å innhente opplysninger fra andre" : "";
    return s.konsultert.length ? s.konsultert.join(", ") + andre : (s.kilder || []).length ? "ingen, vurdert av legen ut fra kildene" + andre : "";
  }
  function grunnlagTekst(s) {
    const antall = (t) => s.meds.filter((m) => m.type === t).length;
    const g = [];
    if (s.meds.length) {
      const d = [["fast", "faste"], ["behov", "ved behov"], ["kur", "kur"], ["ukjent", "uten angitt type"]]
        .filter(([k]) => antall(k)).map(([k, n]) => antall(k) + " " + n);
      g.push(s.meds.length + " legemidler (" + d.join(", ") + ")");
    }
    if (s.samstemt) g.push(utenPasient(s) ? "legemiddellisten er kontrollert mot kildene, ikke samstemt med pasienten" : "legemiddellisten er samstemt");
    if (clean(s.blodtrykk)) g.push("BT " + clean(s.blodtrykk));
    if (clean(s.egfr)) g.push("eGFR " + clean(s.egfr));
    if (clean(s.prover)) g.push(clean(s.prover));
    return g.join(", ");
  }
  // Resultatet av søket står alltid, også uten treff og med det som ikke ble sjekket.
  function sokTekst(s) {
    const f = s.sok;
    if (!f.tilgjengelig || !s.meds.length) return "";
    const grader = [[1, "bør unngås"], [2, "forholdsregler bør tas"], [3, "ingen tiltak nødvendig"]]
      .map(([g, n]) => [f.funn.filter((x) => x.grad === g).length, n]).filter(([a]) => a).map((a) => a.join(" "));
    const res = f.ikkeSjekket.length === s.meds.length ? "ingen av legemidlene ble gjenkjent"
      : f.funn.length ? f.funn.length + " treff" + (grader.length ? " (" + grader.join(", ") + ")" : "") : "ingen treff";
    const uten = (n, l) => (l.length ? ". " + n + ": " + l.join(", ") : "");
    return "Interaksjonssøk (FEST " + f.dato + "): " + res + uten("Ikke sjekket", f.ikkeSjekket) + uten("Ikke vurdert i FEST", f.ikkeVurdert) + ".";
  }
  // Tiltakene står alltid ordrett slik legen har bestemt dem. Kontroller er også noe legen
  // har bestemt. De står i Oppfølging, og «bestilt» bare når legen har krysset av.
  // I notatet uten Claude er det ingen vurdering, så grunnen føyes til her.
  const medGrunn = (t) => clean(t.tekst) + (clean(t.risiko) && !/pga|på grunn av|fordi|begrunnelse/i.test(t.tekst) ? " Begrunnelse: " + clean(t.risiko).replace(/\.$/, "") + "." : "");
  function tiltakLinjer(s, tekst = (t) => clean(t.tekst)) {
    const utf = s.tiltak.filter((t) => t.valg === "utfores" && clean(t.tekst));
    const plan = !clean(s.oppfolging) ? "" : s.bestilt ? "Kontrollene under Oppfølging er bestilt eller satt opp." : "Oppfølging er planlagt, se under.";
    if (utf.length) return ["Tiltak (prioritert):"].concat(utf.map((t, i) => i + 1 + ". " + tekst(t)), s.bestilt && plan ? plan : []);
    if (s.ingenTiltak) return [("Tiltak: Ingen endring nødvendig etter gjennomgangen. " + plan).trim()];
    if (ingenEndring(s)) return [("Tiltak: Legemidlene endres ikke nå. " + plan).trim()];
    return [];
  }
  function senereLinjer(s) {
    const sen = s.tiltak.filter((t) => t.valg === "senere" && clean(t.tekst));
    return sen.length ? ["Vurderes senere:"].concat(sen.map((t) => "- " + clean(t.tekst))) : [];
  }
  const LISTE = "Oppdatert legemiddelliste er gitt til pasienten og andre som trenger den.";
  const skriver = () => { const L = [TITTEL]; return { L, linje: (n, v) => { if (clean(v)) L.push(n + ": " + clean(v)); } }; };

  // Notatet Claude har skrevet samlet, ordnet etter problem. Tiltak og de
  // formelle opplysningene settes inn her, så Claude ikke kan endre dem.
  function samlet(s, t) {
    const { L, linje } = skriver();
    linje("Behov", t.behov);
    linje("Aktuelle plager", s.plager);
    linje("Pasientens mål", s.maal);
    L.push("Vurdering:");
    (t.vurdering || []).forEach((v) => L.push("- " + (clean(v.tema) ? clean(v.tema).replace(/:$/, "") + ": " : "") + clean(v.tekst)));
    const oppf = samletOppfolging(t);
    L.push(...tiltakLinjer(Object.assign({}, s, { oppfolging: oppf })), ...senereLinjer(s));
    linje("Oppfølging", oppf);
    linje("Gjennomført", s.sted);
    linje("Konsultert", konsultertTekst(s));
    linje("Kilder", (s.kilder || []).join(", "));
    linje("Grunnlag", grunnlagTekst(s));
    const sok = sokTekst(s);
    linje("Beslutningsstøtte", (sok ? sok + " " : "") + "KI-utkast (Claude), vurdert av lege");
    linje("Ansvarlig", s.ansvarlig);
    if (s.listeOppdatert) L.push(LISTE);
    return L.join("\n");
  }

  // Notatet uten Claude: satt sammen av feltene. Reserve når Claude ikke er brukt eller ikke svarer.
  function notat(s) {
    const { L, linje } = skriver();
    linje("Behov", s.behov);
    linje("Gjennomført", s.sted);
    linje("Konsultert", konsultertTekst(s));
    linje("Kilder", (s.kilder || []).join(", "));
    linje("Grunnlag", grunnlagTekst(s));
    linje("Aktuelle plager", s.plager);
    linje("Vurdert", s.vurdert.join(", "));
    linje("Pasientens mål", s.maal);
    linje("Beslutningsstøtte", s.stotte.join(", "));
    const sok = sokTekst(s);
    if (sok) {
      L.push(sok);
      // Treff som krever noe, navngis alltid.
      s.interaksjoner.filter((i) => i.med || i.grad <= 2).forEach((i) => L.push("- " + clean(i.tekst) + (i.ok ? " Vurdert, ingen tiltak nødvendig." : "")));
    }
    L.push(...tiltakLinjer(s, medGrunn));
    const uen = s.tiltak.filter((t) => t.valg === "uendret" && clean(t.tekst));
    const ikkeNaa = (t) => t.gjelder === "nytt" || t.gjelder === "kontroll";
    for (const [tittel, liste] of [["Vurdert, beholdes uendret:", uen.filter((t) => !ikkeNaa(t))], ["Vurdert, ikke aktuelt nå:", uen.filter(ikkeNaa)]]) {
      if (!liste.length) continue;
      L.push(tittel);
      liste.forEach((t) => L.push("- " + clean(t.tekst) + ((t.grunner || []).length ? " Begrunnelse: " + t.grunner.map((g) => grunnTekst(g, s)).join(", ") + "." : "")));
    }
    L.push(...senereLinjer(s));
    linje("Oppfølging", s.oppfolging);
    linje("Ansvarlig", s.ansvarlig);
    if (s.listeOppdatert) L.push(LISTE);
    return L.join("\n");
  }

  const api = { samle, sammeNavn, tolkLinjer, utenFnr, finnAtc, interaksjoner, krav, utenPasient, SAMTALE, grunner, grunnTekst, motsigelser, trengerAndre, kontrollSamlet, samletOppfolging, samlet, notat };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.LMG = api;
})(typeof window !== "undefined" ? window : globalThis);
