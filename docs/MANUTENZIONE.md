# Manutenzione (maintainer)

## Il portale è cambiato: aggiornare una ricetta
1. Nel pannello «Verifica pagina» vedi quali campi (❌) non trovano più il selettore.
2. Modifica `recipes/<comma>.json`: aggiungi in testa il nuovo selettore in `fields`, lascia il vecchio come alternativa e alza `version` (es. `2026.09.25-1`).
3. `node tools/publish.mjs` → ricalcola SHA-256, firma con `tools/private-key.jwk`, riscrive `index.json` e copia le ricette di fabbrica in `extension/recipes/`.
4. `git add . && git commit && git push`. Gli utenti ricevono la ricetta entro 30 minuti (o subito con *Controlla aggiornamenti*);
   il pannello mostra la versione e permette il **rollback**.

Una nuova *azione* richiede una nuova versione dell'estensione (campi `schema` / `minExtension`).

## Chiavi di firma
- `tools/private-key.jwk` è **segreta**: non è nel repo (`.gitignore`), tienine un backup fuori da GitHub.
- La chiave pubblica è in `extension/lib/pubkey.js` (resta nel repo, è pubblica).
- Se perdi la chiave privata: `node tools/keygen.mjs --force`, ripubblica le ricette e rilascia una nuova versione dell'estensione
  con la nuova chiave pubblica (le vecchie installazioni non accetteranno più le ricette nuove).
- Chi vuole un proprio canale (fork): `node tools/keygen.mjs` (crea chiavi proprie e sovrascrive `extension/lib/pubkey.js`),
  poi cambia `DEFAULT_INDEX_URL` in `extension/lib/config.js` con l'URL del proprio repo.

## URL degli aggiornamenti
`extension/lib/config.js` → `DEFAULT_INDEX_URL = https://raw.githubusercontent.com/<UTENTE>/<REPO>/main/index.json`.
Gli utenti possono comunque cambiarlo in *Impostazioni* del pannello.

## Test
- Unitari: `node --test tests/unit.test.mjs tests/coge.test.mjs tests/fornitori.test.mjs`.
- End-to-end con Chrome reale (portale finto, finto GitHub, aggiornamento, firma manomessa, rollback):
  `cd tests/e2e && npm i && node e2e.mjs` (usa `CHROME=/percorso/chrome` se serve). Richiede `tools/private-key.jwk`; senza, il test si salta.

## Pubblicazione sul Chrome Web Store (non in elenco)
Zippa il contenuto di `extension/` (solo codice dell'estensione) e caricalo dal Developer Dashboard con visibilità *Unlisted*.
Giustificazione permessi: `scripting`/host opzionali per compilare il portale, `sidePanel` per l'UI,
`alarms` + `raw.githubusercontent.com` per le ricette, `notifications` per gli avvisi di pausa.
Dettagli e costi: [GUIDA.md](GUIDA.md).

## Protezioni consigliate su GitHub
- Branch `main` protetto: PR obbligatorie, CI verde, *Require review from Code Owners* (vedi `.github/CODEOWNERS`).
- Abilita *secret scanning* e *push protection* nelle impostazioni del repository.
