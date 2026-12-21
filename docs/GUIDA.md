# Morosità Runner — guida rapida

Tre cose da sapere: **1)** come provarla adesso, **2)** come metterla online, **3)** Chrome o Firefox (e quanto costa).

---

## 1. Provarla subito in Chrome (senza il sito ufficiale)

Nel repo c'è un **sito di prova** (`dev/sito-prova/`) costruito con due pagine salvate dal portale
(`form.html` = form, `dopo-verifica.html` = esito).
Non contiene dati reali e non parla con nessun server esterno.

### A. Avvia il sito di prova
```bash
cd morosita-runner
node dev/sito-prova/server.mjs
```
Lascia il terminale aperto. Pagine utili:
- form: <http://localhost:8765/MorosiWeb/ricerca.html>
- registro delle richieste ricevute (si aggiorna da solo): <http://localhost:8765/>

Come risponde il sito (deterministico, così puoi ripetere le prove):

| Situazione | Risposta del sito | Cosa deve fare l'estensione |
|---|---|---|
| CF "normale" | SOGGETTO NON INADEMPIENTE | clicca *Nuova Ricerca* e va avanti da sola |
| ~1 CF su 10 | SOGGETTO INADEMPIENTE | **si ferma** con notifica |
| ~1 CF su 23 | errore del portale | **si ferma** |
| casella "Accetto" non spuntata | errore | (l'estensione la spunta da sola) |

### B. Carica l'estensione in Chrome
1. Scrivi `chrome://extensions` nella barra degli indirizzi.
2. In alto a destra attiva **Modalità sviluppatore**.
3. Clic su **Carica estensione non pacchettizzata** e scegli la cartella
   `morosita-runner/extension` (quella che contiene `manifest.json`).
4. Clic sull'icona a forma di puzzle → **puntina** accanto a "Morosità Runner".

Dopo una modifica al codice: sempre in `chrome://extensions`, clic sulla freccia circolare ↻ dell'estensione.

### C. Fai un giro di prova
1. Apri <http://localhost:8765/MorosiWeb/ricerca.html> e lascia quella scheda **attiva**.
2. Clic sull'icona dell'estensione → si apre il pannello laterale.
3. **Ricetta**: scegli *48-bis comma 1-bis (stipendi > 2.500 €)*.
4. **Importa file**: scegli un tuo CSV di prova (colonne `n.riga,F,CF,STIPENDIO,euro,centesimi`, es. `0,F,RSSMRA85T10A562S,STIPENDIO,2587,99`):
   viene riconosciuto come CSV e le righe sono subito pronte. In alternativa apri «Oppure incolla le righe» e incolla 20–30 righe fittizie.
   **Non mettere dati reali nel repo.**
5. **Verifica pagina** → devono comparire tutti ✅.
6. **Avvia**. Chrome chiede il permesso per `localhost`: consenti.
7. Guarda il pannello: log riga per riga, barra di avanzamento, pausa sugli inadempienti/errori.
   Quando si ferma: torna al form (o ricarica la pagina di ricerca) e premi **Riprendi**.
8. A fine giro **Scarica risultati (CSV)**.

### D. Prova la parte "aggiornamento da GitHub" (opzionale)
Serve solo dopo aver pubblicato il repo (vedi §2). Nel pannello → *Impostazioni* incolla l'URL di `index.json`
e premi *Salva*. Per simulare un sito cambiato: nel repo cambia un selettore in `recipes/comma1bis.json`,
alza `version`, esegui `node tools/publish.mjs` (solo maintainer: serve la chiave privata), fai push, poi *Controlla aggiornamenti*.
(Lo scenario è coperto da un finto GitHub locale: `tests/e2e`, solo maintainer.)

### E. Prima del vero portale
Il sito di prova non riproduce: il login, eventuali script del portale che si comportano diversamente,
e i form di comma 1 e comma 1-ter (non esiste una pagina salvata: i selettori vengono dalle macro UI.Vision originali).
Fai 2–3 righe a mano con l'estensione per ciascun comma prima di lanciare un file intero.

### F. Importare un file COGE (al posto del vecchio convertitore Python)
Il pannello ha un solo punto di importazione, il passo **2 · Importa file**: il formato viene riconosciuto dal contenuto
(file COGE `File_Massivo….txt` / `IRMEQS….txt`, elenco fornitori `.xlsx`, oppure CSV già pronto per il runner) e sotto il selettore compare come è stato riconosciuto.
Con un CSV le righe sono subito pronte per **Avvia**. Con un file COGE o un xlsx compaiono i controlli: verifica la tipologia (1-ter è la predefinita) e il **tipo di pagamento** (STIPENDIO / FATTURA).
Le righe con ⚠ non superano i controlli: **Escludi le righe con problemi** le toglie. Poi:
- **Usa nel runner** → le righe selezionate diventano le «Righe pronte per Avvia» (in fondo allo stesso passo);
- **Scarica IRMEQS** → file per «Invio Flussi», con il **contatore** che scegli tu (es. 20 → `IRMEQS20260000000020.txt`);
- **Righe escluse** → file COGE con le righe tolte, da ricaricare in futuro (ad esempio con il comma 1 se superavano i 5.000 €).
Il simbolo **ⓘ** accanto a ogni passo spiega cosa fa.

---

## 2. Come metterla "online"

Sono **due cose separate**:

### 2a. Le ricette (i selettori) → GitHub — gratis
1. Il repo è **pubblico**: le ricette contengono solo nomi di campi, nessun dato. Le ricette sorgente sono in `recipes/`, l'indice firmato in `index.json` (entrambi nella radice, serviti da raw.githubusercontent.com; `.gitattributes` evita conversioni di fine riga che invaliderebbero le firme).
2. L'URL da dare all'estensione è
   `https://raw.githubusercontent.com/<UTENTE>/<REPO>/main/index.json`
3. Scrivilo in `extension/lib/config.js` (`DEFAULT_INDEX_URL`) **prima** di pubblicare l'estensione:
   così gli utenti non devono configurare nulla.
4. Quando il sito cambia: modifica il selettore → `node tools/publish.mjs` → push. Nessuno reinstalla niente.

⚠ La chiave privata `tools/private-key.jwk` firma le ricette: **non metterla su GitHub** e fanne un backup.

### 2b. L'estensione (il programma) → un negozio o installazione diretta
Le ricette si aggiornano da sole; l'estensione stessa cambia raramente (solo per nuove funzioni).

| Modo | Costo | Pro | Contro |
|---|---|---|---|
| **Chrome Web Store, "Non in elenco"** | **5 $ una tantum** (registrazione sviluppatore) | link da mandare ai colleghi, installazione con un clic, **aggiornamenti automatici**; funziona anche su **Edge** | serve account Google + revisione (da ore a qualche giorno) |
| ZIP + "Modalità sviluppatore" | gratis | nessuna revisione | ogni utente deve caricarla a mano, avviso di Chrome a ogni avvio, aggiornamenti manuali |
| Installazione forzata via policy aziendali (GPO/MDM) | gratis | invisibile per l'utente | serve un amministratore IT e un file `.crx` ospitato da voi |

**Passi per il Web Store non in elenco**
1. <https://chrome.google.com/webstore/devconsole> → registrati e paga la quota una tantum.
2. Prepara lo ZIP: tutto il contenuto di `extension/` (contiene solo il codice dell'estensione).
3. *Nuovo elemento* → carica lo ZIP → compila la scheda (descrizione, icona 128 px è già inclusa, almeno uno screenshot).
4. Visibilità: **Non in elenco** (chi ha il link può installare, non compare nelle ricerche).
5. Nella sezione privacy dichiara che **non si raccolgono né trasmettono dati personali**; giustifica i permessi:
   `scripting` e permesso sui siti = compilare il portale, `sidePanel` = interfaccia, `alarms` + `raw.githubusercontent.com` = aggiornare le ricette, `notifications` = avvisi di pausa.
6. Invia in revisione; gli aggiornamenti successivi dell'estensione si caricano allo stesso modo (alzando `version` in `manifest.json`).

---

## 3. Chrome o Firefox? Quale costa meno?

| | Chrome (Web Store) | Firefox (addons.mozilla.org) |
|---|---|---|
| Costo per pubblicare | **5 $ una tantum** | **gratis** |
| Distribuzione privata | "Non in elenco" | "Non elencato" (l'estensione viene firmata da Mozilla e scarichi il `.xpi`) |
| Copre anche | **Microsoft Edge** (stesse estensioni) e Brave/Opera | solo Firefox |
| Lavoro di adattamento | nessuno: **è già scritta per Chrome** | serve una versione Firefox (vedi sotto) |
| Utenti tipici in enti/uffici | quasi tutti Chrome o Edge | pochi |

**Risposta breve:** Firefox costa meno (0 €), ma Chrome costa 5 $ **una volta sola** e con lo stesso pacchetto copri Chrome **ed Edge**,
che sono con ogni probabilità i browser dei tuoi colleghi. Consiglio: **Chrome Web Store non in elenco**. Firefox solo se qualcuno lo usa davvero.

**Cosa cambierebbe per Firefox** (non l'ho fatto né provato, è una stima):
- il pannello laterale usa `sidePanel` (solo Chrome) → in Firefox si usa `sidebar_action`;
- il `background` in Firefox è uno script "event page", non un service worker → un `manifest` diverso;
- motore, ricette, CSV e test restano identici. Sono poche modifiche, ma vanno testate in Firefox reale.

I prezzi e i tempi di revisione sono quelli che conosco: **ricontrollali** sulle pagine ufficiali di Chrome Web Store e Mozilla prima di pagare o promettere date.

---

## Riepilogo comandi

```bash
cd morosita-runner
node dev/sito-prova/server.mjs                                                  # sito di prova su http://localhost:8765
node --test tests/unit.test.mjs tests/coge.test.mjs tests/fornitori.test.mjs   # test unitari
node tools/publish.mjs                                                          # SOLO maintainer: hash + firma + index.json
```
