# Publisering i Chrome Web Store

Alt som trengs for å publisere utvidelsen **privat** i Chrome Web Store: pakke, bilder og
tekstene som skal limes inn i utviklerdashbordet
([chrome.google.com/webstore/devconsole](https://chrome.google.com/webstore/devconsole)).

| Fil | Brukes til |
|---|---|
| `../icons/icon128.png` | Butikkikon (128×128) |
| `skjermbilde-1-svar.png` | Skjermbilde 1 (1280×800): KI-svar i et meldingsvindu med fiktiv pasient |
| `skjermbilde-2-innstillinger.png` | Skjermbilde 2 (1280×800): avsender, API-nøkkel og samtykke |
| `promo-440x280.png` | Lite promobilde (440×280) |
| `skjermbilder.js` | Lager bildene på nytt (`node store/skjermbilder.js`, krever Playwright) |

## 1. Lag pakken

```bash
python3 pakk.py
```

Skriptet lager `dist/fastlegeki-pasientsky-<versjon>.zip`. Pakken har ikke `key`-feltet, fordi butikken
avviser det ved første opplasting. Skriptet stopper hvis noe butikken krever mangler.

## 2. Nytt element

1. Dashbordet → **Nytt element** → last opp zip-filen.
2. Under **Konto**: sett utgivernavn til *Helsekode* og bekreft e-postadressen. Butikken ber deg også
   oppgi om du er næringsdrivende (EUs DSA). Helsekode er et selskap, og da vises firmaets
   kontaktopplysninger på oppføringen.

## 3. Butikkoppføring

- **Språk:** norsk (bokmål)
- **Kategori:** Produktivitet
- **Butikkikon:** `icons/icon128.png`
- **Skjermbilder:** `skjermbilde-1-svar.png` og `skjermbilde-2-innstillinger.png`
- **Lite promobilde:** `promo-440x280.png`
- **Nettsted:** `https://helsekode.no/fastlegeki-pasientsky/`
- **Brukerstøtte:** `https://helsekode.no/fastlegeki-pasientsky/#brukerstotte`

**Sammendrag** hentes fra manifestet (maks 132 tegn).

**Beskrivelse** (lim inn):

```text
Verktøy for fastleger som bruker journalsystemet PasientSky.

• Journalnotat fra FastlegeKI: Trykk «Overfør tekst» i FastlegeKI, så fordeles notatet på journalfeltene i PasientSky (Anamnese, Kliniske funn, Vurdering og Behandlingsplan). Feltene finnes automatisk.
• KI-forslag til pasientmeldinger: Lag forslag til svar på e-konsultasjoner og nye meldinger med Claude fra Anthropic, med din egen hilsen. Et kort journalnotat legges på utklippstavlen. Du leser alltid gjennom og sender selv.
• Hurtigknapper og maler for vanlige svar, som «Resept sendt» og «Be om time».
• Hotstrings: skriv en kort kode, så byttes den ut med ferdig tekst. Kan også brukes med hurtigtaster.

Krav:
• Tilgang til PasientSky (og FastlegeKI for overføring av notater).
• Egen API-nøkkel fra Anthropic for KI-funksjonen. Legekontoret må ha databehandleravtale med Anthropic.

Personvern:
Utvidelsen har ingen egen server og ingen sporing. Pasienttekst sendes bare til Anthropic, og bare når du trykker «Generer svar». Overført journaltekst ligger kort i nettleseren og slettes automatisk.
Personvernerklæring: https://helsekode.no/fastlegeki-pasientsky/personvern/

Utvidelsen er laget av Helsekode og er ikke tilknyttet eller godkjent av PasientSky.
```

## 4. Personvernpraksis

Feltene under er på engelsk, fordi det er språket gjennomgangen sikrest forstår.

**Single purpose:**

```text
Helps general practitioners document consultations and answer patients in the PasientSky electronic health record: it moves note text from FastlegeKI into PasientSky's journal fields, drafts patient messages with Claude (Anthropic), and expands the user's own text shortcuts.
```

**Begrunnelse for tillatelser:**

| Tillatelse | Tekst |
|---|---|
| `storage` | `Stores the user's settings (journal headings, message templates, text shortcuts, sender name, Anthropic API key) and short-lived state that passes the note text from the FastlegeKI tab to the PasientSky tab. Note text is deleted after one hour and when Chrome restarts.` |
| `clipboardWrite` | `Puts the short journal note that accompanies a drafted patient reply on the clipboard, so the doctor can paste it into the health record.` |
| `scripting` | `Registers the text-shortcut content script on the extra websites the user adds in the settings page (only after the user grants permission for that site).` |
| Vertstillatelser | `pasientsky.no: fills the journal fields and shows the message assistant in the PasientSky health record. fastlegen.com: reads the note when the user clicks "Transfer text" in FastlegeKI. api.anthropic.com: sends the user's request to Claude with the user's own API key. Optional access to other sites is requested one site at a time, only when the user adds that site for text shortcuts.` |

**Ekstern kode:** *Nei, jeg bruker ikke ekstern kode.* All kode ligger i pakken. Utvidelsen henter
bare data (svar fra Claude), aldri skript.

**Databruk** – kryss av for:

- **Personlig identifiserbar informasjon** (avsendernavnet, og navn som står i pasientmeldinger)
- **Helseinformasjon** (journaltekst og pasientmeldinger)
- **Autentiseringsinformasjon** (brukerens egen API-nøkkel til Anthropic)
- **Personlig kommunikasjon** (pasientmeldinger som sendes til Claude når brukeren ber om et forslag)
- **Nettstedsinnhold** (tekst som leses fra PasientSky og FastlegeKI)

Ikke kryss av for *brukeraktivitet*: tastetrykk leses bare lokalt for å kjenne igjen hotstring-koder.
De lagres ikke og sendes ingen steder.

**Bekreftelser** – kryss av for alle tre (selges ikke, brukes ikke til andre formål, brukes ikke til
kredittvurdering).

**Personvernerklæring:** `https://helsekode.no/fastlegeki-pasientsky/personvern/`

**Instruksjoner for testing** (hvis dashbordet spør):

```text
PasientSky is a closed electronic health record for Norwegian GP clinics, so reviewers cannot log in. The settings page (right-click the toolbar icon → Options) works without login and shows all options, including the disclosure and consent for the AI feature. The extension only sends data to api.anthropic.com, and only after the user has entered their own API key, confirmed the disclosure and clicked "Generate reply".
```

## 5. Distribusjon

- **Synlighet:** *Privat*.
- **Hvem:** legg kollegenes Google-kontoer inn som testere under **Konto**. Du kan også knytte en
  Google-gruppe til utvidelsen, og da legger du til og fjerner folk i gruppen.
- Send til gjennomgang. Etter godkjenning får du en lenke til utvidelsen i butikken. Del den med
  kollegene. De må være logget inn i Chrome med kontoen du la inn.

## 6. Bytte fra utviklerversjonen

Butikkversjonen får en ny ID, så innstillingene følger ikke med av seg selv:

1. Åpne innstillingene i utviklerversjonen og trykk **Eksporter innstillinger**.
2. Installer fra butikken, åpne innstillingene og **importer** filen.
3. Fjern utviklerversjonen i `chrome://extensions`, ellers kjører begge i PasientSky.

## 7. Nye versjoner

1. Øk `version` i `manifest.json`.
2. Kjør `python3 pakk.py`.
3. Dashbordet → utvidelsen → **Pakke** → last opp ny pakke → send til gjennomgang.

Kollegene får den nye versjonen automatisk når den er godkjent.
