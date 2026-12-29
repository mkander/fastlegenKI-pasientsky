/* fest.js — henter interaksjonsdata direkte fra DMP, så dataene holdes
 * oppdatert uten ny versjon av utvidelsen.
 *
 * Panelet spør www.dmp.no høyst én gang i døgnet om FEST-filen er endret
 * (ETag). Er den det, lastes den ned (ca. 15 MB), pakkes ut mens den leses, og
 * bare det panelet trenger tas vare på i nettleseren. Ingen pasientopplysninger
 * er med i forespørselen. Feiler noe, brukes forrige utgave videre.
 *
 * Utdraget: { dato, etag, produkter: [["metoprolol depottab 50 mg", "C07AB02"]],
 *   regler: [{ g, a, b, k, h, s }], ikkeVurdert: [atc] }
 * a/b er ATC-koder, eller "n:navn" for virkestoff som ikke har egen kode. */
(function (root) {
  "use strict";
  const URL_FEST = "https://www.dmp.no/globalassets/documents/om-oss/distribusjon-av-legemiddeldata/fest/festfiler/fest251.zip";
  const LAGER = "flk-fest-v1";
  const NOKKEL = "https://www.dmp.no/flk-utdrag";
  const DOGN = 24 * 60 * 60 * 1000;

  /* ---------- zip: én deflate-pakket fil ---------- */
  function xmlStrom(buf) {
    const v = new DataView(buf);
    let e = buf.byteLength - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error("FEST-filen er ikke en gyldig zip-fil.");
    const c = v.getUint32(e + 16, true);
    if (v.getUint32(c, true) !== 0x02014b50) throw new Error("FEST-filen har uventet format.");
    const metode = v.getUint16(c + 10, true);
    const storrelse = v.getUint32(c + 20, true);
    const l = v.getUint32(c + 42, true);
    const start = l + 30 + v.getUint16(l + 26, true) + v.getUint16(l + 28, true);
    const s = new Blob([new Uint8Array(buf, start, storrelse)]).stream();
    if (metode === 0) return s;
    if (metode !== 8) throw new Error("FEST-filen er pakket på en ukjent måte.");
    return s.pipeThrough(new DecompressionStream("deflate-raw"));
  }

  /* ---------- lese XML-en bit for bit (den er over 100 MB) ---------- */
  const ENT = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
  const dek = (s) => String(s || "")
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, x, d, n) => (x ? String.fromCodePoint(parseInt(x, 16)) : d ? String.fromCodePoint(Number(d)) : ENT[n] || m))
    .replace(/\s+/g, " ").trim();
  const felt = (s, t) => { const m = new RegExp("<" + t + ">([\\s\\S]*?)</" + t + ">").exec(s); return m ? dek(m[1]) : ""; };
  const atcer = (s) => Array.from(s.matchAll(/<Atc V="([^"]+)"/g), (m) => m[1]);

  async function les(strom) {
    const ut = { dato: "", produkter: [], regler: [], ikkeVurdert: [] };
    const virkestoff = {};
    const uloste = []; // [liste, id] – virkestoff uten ATC, navnet slås opp til slutt
    const sett = new Set();

    function oppforing(type, s) {
      if (!/<Status V="A"/.test(s.slice(0, 400))) return;
      if (type === "Virkestoff") {
        const v = s.slice(s.indexOf("<Virkestoff"));
        virkestoff[felt(v, "Id")] = felt(v, "Navn").toLowerCase();
      } else if (type !== "Interaksjon") {
        const navn = felt(s, "NavnFormStyrke").toLowerCase();
        const atc = atcer(s)[0];
        // ATC-navnet er med som reserve, for virkestoff uten eget generisk navn
        // i FEST (f.eks. levotyroksin). Bare enkeltord: «levotyroksin og
        // liotyronin» er et annet legemiddel.
        const m = /<Atc V="[^"]+"[^>]*DN="([^"]+)"/.exec(s);
        for (const n of [navn, m && /^[^ ,]+$/.test(m[1]) ? dek(m[1]).toLowerCase() : ""]) {
          if (n && atc && !sett.has(n + "|" + atc)) { sett.add(n + "|" + atc); ut.produkter.push([n, atc]); }
        }
      } else if (s.indexOf("<InteraksjonIkkeVurdert>") !== -1) {
        ut.ikkeVurdert.push(...atcer(s));
      } else {
        const grupper = Array.from(s.matchAll(/<Substansgruppe>([\s\S]*?)<\/Substansgruppe>/g), (m) => {
          const liste = [];
          for (const x of m[1].matchAll(/<Substans>\s*<Substans>[\s\S]*?<\/Substans>([\s\S]*?)<\/Substans>/g)) {
            const a = atcer(x[1])[0];
            const ref = felt(x[1], "RefVirkestoff");
            if (a) liste.push(a);
            else if (ref) uloste.push([liste, ref]);
          }
          return liste;
        });
        if (grupper.length !== 2) return;
        const g = /<Relevans V="(\d+)"/.exec(s);
        ut.regler.push({ g: g ? Number(g[1]) : 0, a: grupper[0], b: grupper[1],
          k: felt(s, "KliniskKonsekvens"), h: felt(s, "Handtering"), s: felt(s, "Situasjonskriterium") });
      }
    }

    const START = /<Oppf(Interaksjon|LegemiddelVirkestoff|LegemiddelMerkevare|Virkestoff)>/g;
    const leser = strom.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    for (;;) {
      const { value, done } = await leser.read();
      if (value) buf += value;
      if (!done && buf.length < 1 << 20) continue;
      if (!ut.dato) ut.dato = felt(buf, "HentetDato").slice(0, 10);
      let pos = 0;
      let m;
      START.lastIndex = 0;
      while ((m = START.exec(buf))) {
        const slutt = "</Oppf" + m[1] + ">";
        const e = buf.indexOf(slutt, m.index);
        if (e === -1) { pos = m.index; break; }
        oppforing(m[1], buf.slice(m.index, e));
        START.lastIndex = pos = e + slutt.length;
      }
      if (done) break;
      // Behold en påbegynt oppføring, ellers bare nok til en avkuttet starttagg.
      buf = m ? buf.slice(pos) : buf.slice(Math.max(pos, buf.length - 40));
    }
    for (const [liste, id] of uloste) if (virkestoff[id]) liste.push("n:" + virkestoff[id]);
    return ut;
  }

  /* ---------- lager og oppdatering ---------- */
  async function lagret() {
    try {
      const r = await (await caches.open(LAGER)).match(NOKKEL);
      return r ? await r.json() : null;
    } catch (e) { return null; }
  }
  async function lagre(d) {
    await (await caches.open(LAGER)).put(NOKKEL, new Response(JSON.stringify(d)));
  }

  // Returnerer nytt utdrag, eller null når det lagrede fortsatt er det nyeste.
  // min: laveste antall oppføringer som godtas (overstyres av testene).
  async function oppdater(gammel, tving, min) {
    if (gammel && !tving && Date.now() - gammel.sjekket < DOGN) return null;
    const hode = await fetch(URL_FEST, { method: "HEAD", cache: "no-store", credentials: "omit" });
    if (!hode.ok) throw new Error("DMP svarte med feil " + hode.status + ".");
    const etag = hode.headers.get("etag") || hode.headers.get("last-modified") || "";
    if (gammel && etag && etag === gammel.etag) {
      await lagre(Object.assign(gammel, { sjekket: Date.now() }));
      return null;
    }
    const r = await fetch(URL_FEST, { cache: "no-store", credentials: "omit" });
    if (!r.ok) throw new Error("DMP svarte med feil " + r.status + ".");
    const ny = await les(xmlStrom(await r.arrayBuffer()));
    // Har DMP endret formatet, skal en tom eller halv liste aldri tas i bruk.
    const g = min || 5000;
    if (!/^\d{4}-\d\d-\d\d$/.test(ny.dato) || ny.regler.length < g || ny.produkter.length < g ||
        ny.regler.some((x) => !x.a.length && !x.b.length)) {
      throw new Error("FEST-filen fra DMP har uventet innhold, så den er ikke tatt i bruk.");
    }
    ny.etag = etag;
    ny.sjekket = Date.now();
    await lagre(ny);
    return ny;
  }

  const api = { lagret, oppdater, les, xmlStrom };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FEST = api;
})(typeof window !== "undefined" ? window : globalThis);
