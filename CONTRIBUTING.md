# Come contribuire

Grazie per l'interesse! Il progetto è piccolo e senza build: basta Node.js e Chrome.

## Flusso
1. Fai un **fork** e crea un branch (`git checkout -b mia-modifica`).
2. Modifica il codice; dopo ogni modifica in `chrome://extensions` premi ↻ sull'estensione caricata da `extension/`.
3. Esegui i test:
   ```bash
   node --test tests/unit.test.mjs tests/coge.test.mjs tests/fornitori.test.mjs
   ```
4. Apri una **pull request** compilando il modello. La CI esegue gli stessi test.

## Dove mettere le mani
| Voglio… | Tocca… |
|---|---|
| cambiare l'interfaccia | `extension/sidepanel.html`, `sidepanel.css`, `sidepanel.js`, `coge-panel.js` |
| cambiare la logica (COGE, CSV, fornitori, xlsx) | `extension/lib/*.js` (funzioni pure, con test in `tests/`) |
| cambiare i testi di aiuto ⓘ | `extension/lib/help.js` |
| aggiornare un selettore del portale | `recipes/<comma>.json` |
| cambiare come si compila una pagina | `extension/lib/inject.js`, `extension/background.js` |

Aggiungi o aggiorna un test per ogni comportamento che cambi (`tests/*.test.mjs`).

## Regola per le ricette (`recipes/*.json`)
Le ricette sono **solo dati** (azioni `type / select / check / click / wait`, esiti `next / pause / click:<campo>`).
- Nei `fields` aggiungi **in testa** il selettore nuovo e lascia il vecchio come alternativa.
- Alza `version` (formato `AAAA.MM.GG-N`, es. `2026.09.25-1`).
- **Non** modificare a mano `index.json`: contiene hash e firme che genera il maintainer con `tools/publish.mjs`.
  Una PR con ricette modificate ma non ancora firmate è normale: il maintainer firma dopo averla approvata.
- Una nuova *azione* (non solo un nuovo selettore) richiede codice nell'estensione e un aumento di `schema` / `minExtension`.

## Dati personali: mai nel repo
Il portale tratta codici fiscali e importi reali. In issue, PR, fixture e screenshot usa **solo dati inventati**
(es. `RSSMRA85T10A562S`, partite IVA `99999999990`). Le fixture in `tests/fixtures/` sono anonimizzate: se ne aggiungi una,
sostituisci prima CF, id pagamento e nominativi.

## Segreti
`tools/private-key.jwk` (chiave di firma) non esiste nel repo e non va mai committata (è in `.gitignore`).
Se vuoi sperimentare con un tuo canale di ricette, usa le tue chiavi: vedi [docs/MANUTENZIONE.md](docs/MANUTENZIONE.md).

## Stile
JavaScript moderno (ES modules), senza dipendenze a runtime, commenti in italiano come nel resto del progetto.
