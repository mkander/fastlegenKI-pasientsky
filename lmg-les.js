/* lmg-les.js — leser legemiddelliste og Klinikk notat for legemiddelgjennomgang.
 *
 * Kjøres bare når legen henter i panelet (lmg.js), eller åpner det med
 * automatisk henting slått på, via
 * chrome.scripting.executeScript i alle rammer utvidelsen har tilgang til.
 * Leser bare; klikker ikke, endrer ikke siden og lagrer ingenting. Verdien av
 * siste uttrykk går tilbake til panelet.
 *
 * To kilder for legemidler:
 *   sfm      – forskrivningsmodulen (client.pasientsky.forskrivning.no):
 *              rader (.grid-lib-item) under «Fast», «Behov» og «Kur».
 *   oversikt – tabellen med Legemiddel/Bruksområde/Dosering ved siden av
 *              Klinikk notat (pasientsky.no). Sier ikke om noe er fast.
 * Alder og kjønn leses fra pasientlinjen øverst i PasientSky (.selected-patient).
 * Fanen for private notater ved siden av Klinikk notat (.tab-personal) leses aldri. */
(() => {
  "use strict";
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const text = (el) => clean(el && el.textContent);
  const visible = (el) => {
    if (!el || !el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none";
  };
  // Skjulte vinduer ligger igjen i siden med størrelse 0 — de kan tilhøre en
  // annen pasient og skal aldri leses.
  if (!window.innerWidth || !window.innerHeight) return null;

  const kategori = (s) => {
    const t = clean(s).toLowerCase();
    if (/^fast/.test(t)) return "fast";
    if (/behov/.test(t)) return "behov";
    if (/^kur/.test(t)) return "kur";
    return "ukjent";
  };

  // Strukturert dosering: én verdi per tidspunkt, med bokstav fra kolonnehodet.
  function dosering(td, tider) {
    const p = Array.from(td.querySelectorAll(".structured-dose .period")).map(text);
    if (!p.length) return text(td);
    if (p.length !== tider.length) return p.map((v) => v || "0").join("+");
    return p.map((v, i) => (v && v !== "0" ? tider[i] + ": " + v : "")).filter(Boolean).join(", ");
  }

  function lesSfm() {
    const table = Array.from(document.querySelectorAll(".general-table"))
      .find((t) => visible(t) && t.querySelector(".grid-lib-item"));
    if (!table) return null;
    const head = Array.from(table.children).find((c) => c.querySelector(".header-content"));
    if (!head) return null;
    const cols = Array.from(head.children);
    const col = (re) => cols.findIndex((c) => re.test(text(c.querySelector(".header-content") || c)));
    const iNavn = col(/^legemiddel/i);
    const iForm = col(/^form/i);
    const iStyrke = col(/^styrke/i);
    const iBruk = col(/^bruksområde/i);
    const iDose = col(/^dosering/i);
    if (iNavn < 0 || iDose < 0) return null;
    const tider = Array.from(cols[iDose].querySelectorAll(".structured-dose-header > div")).map(text);

    const items = [];
    let hoppet = 0;
    let kat = "ukjent";
    for (const child of table.children) {
      const tittel = child.querySelector(".category-text-style");
      if (tittel) { kat = kategori(text(tittel)); continue; }
      for (const row of child.querySelectorAll(".grid-lib-item")) {
        const tds = Array.from(row.children);
        const cell = (i) => (i >= 0 && tds[i] ? tds[i] : null);
        const navn = text(cell(iNavn));
        // Annet antall celler enn kolonner: cellene kan være forskjøvet. Ikke gjett.
        if (!navn || tds.length !== cols.length) { hoppet++; continue; }
        items.push({
          navn, form: text(cell(iForm)), styrke: text(cell(iStyrke)),
          bruk: text(cell(iBruk)), dose: dosering(cell(iDose), tider),
          type: kat,
          aktiv: row.classList.contains("lib-bg-active"),
          sfmVarsel: !!row.querySelector('ba-ico-interaction, [class*="interaction"][class*="warning"]')
        });
      }
    }
    const fane = text(document.querySelector("sub-menu-drugs ba-tab-button .active"));
    const n = /\((\d+)\)/.exec(fane);
    const pas = text(document.querySelector("app-main-header-patient .patient-container > span"));
    return {
      kilde: "sfm", items, hoppet,
      antallIFane: n ? Number(n[1]) : null,
      // Navnet vises bare i panelet, så legen ser at det er riktig pasient.
      pasient: pas.replace(/^[^:]{1,20}:\s*/, "").replace(/\d{6}\s?\d{5}/g, "").trim()
    };
  }

  function lesOversikt() {
    for (const t of document.querySelectorAll("table.datagrid")) {
      if (!visible(t)) continue;
      const h = Array.from(t.querySelectorAll("thead th")).map(text);
      const ix = (re) => h.findIndex((x) => re.test(x));
      const iN = ix(/^legemiddel/i), iB = ix(/^bruksområde/i), iD = ix(/^dosering/i);
      if (iN < 0 || iB < 0 || iD < 0) continue;
      const items = [];
      let hoppet = 0;
      for (const r of t.querySelectorAll("tbody > tr")) {
        const tds = Array.from(r.children);
        if (tds.length !== h.length || !text(tds[iN])) { hoppet++; continue; }
        items.push({ navn: text(tds[iN]), form: "", styrke: "", bruk: text(tds[iB]),
          dose: text(tds[iD]), type: "ukjent", aktiv: true, sfmVarsel: false });
      }
      if (items.length) return { kilde: "oversikt", items, hoppet, antallIFane: null, pasient: "" };
    }
    return null;
  }

  function lesNotat() {
    const ta = Array.from(document.querySelectorAll(".tab-clinic .patient-note textarea")).find((t) => clean(t.value));
    // Fanen kan være skjult bak den andre notatfanen; da må selve notatdelen vises.
    if (!ta || !visible(ta.closest(".patient-notes-wrapper"))) return "";
    return ta.value.trim();
  }

  // «K78 010148 12345 | …». Fødselsnummeret tas aldri med videre.
  function lesHode() {
    const h = Array.from(document.querySelectorAll(".selected-patient")).filter(visible);
    if (h.length !== 1) return null;
    const m = /^([KFJMG])\s?(\d{1,3})(?=\s+\d{6})/.exec(text(h[0].querySelector(".selected-patient-description")));
    const navn = text(h[0].querySelector(".selected-patient-link")).replace(/\d{6}\s?-?\s?\d{5}/g, "").trim();
    if (!navn) return null;
    return { navn, alder: m ? m[2] : "", kjonn: m ? (/[MG]/.test(m[1]) ? "Mann" : "Kvinne") : "" };
  }

  const sfm = /(^|\.)forskrivning\.no$/.test(location.hostname);
  const liste = sfm ? lesSfm() : lesOversikt();
  const notat = sfm ? "" : lesNotat();
  const hode = sfm ? null : lesHode();
  return liste || notat || hode ? { liste, notat, hode } : null;
})();
