# Morosità Runner

Estensione Chrome (Manifest V3, JavaScript puro, **nessun build**) che legge un CSV e compila in automatico i form del
portale Morosità (verifica inadempienza, art. 48-bis DPR 602/73). Sostituisce le macro UI.Vision
`Verifica_Inadempienti_COMMA1 / COMMA1BIS / COMMA1TER`.

I selettori dei campi stanno in **ricette JSON firmate**, che si aggiornano da questo repository senza reinstallare
l'estensione. Nessun dato del CSV lascia il browser (vedi [PRIVACY.md](PRIVACY.md)).

> Progetto open source (licenza [MIT](LICENSE)): chiunque può clonarlo, modificarlo e proporre miglioramenti.
> Leggi [CONTRIBUTING.md](CONTRIBUTING.md).

## Cosa fa
- Compila i form dei commi 1, 1-bis e 1-ter riga per riga, con pausa su INADEMPIENTE, errori del portale o pagina sbagliata.
- **Importa file** da un unico selettore, riconoscendo il formato dal contenuto: file COGE (`File_Massivo….txt` / `IRMEQS….txt`),
  elenco fornitori `.xlsx` (colonne riconosciute per nome) o CSV già pronto per il runner.
- Per COGE e xlsx controlla le righe (soglie, codice fiscale, tipo soggetto), le trasferisce al runner,
  genera il file **IRMEQS** per «Invio Flussi» e il file delle righe escluse.
- Scarica i risultati in CSV.

Ogni passo del pannello ha un simbolo **ⓘ** con la spiegazione (testi in `extension/lib/help.js`).

## Provarla in 5 minuti
1. Scarica o clona il repo.
2. Avvia il sito finto del portale (serve [Node.js](https://nodejs.org) ≥ 20):
   ```bash
   node dev/sito-prova/server.mjs      # http://localhost:8765/MorosiWeb/ricerca.html
   ```
3. In Chrome apri `chrome://extensions`, attiva **Modalità sviluppatore** → **Carica estensione non pacchettizzata** → cartella `extension/`.
4. Apri il sito finto, clic sull'icona dell'estensione (si apre il pannello laterale), scegli la ricetta, incolla qualche riga
   fittizia come `0,F,RSSMRA85T10A562S,STIPENDIO,2587,99` → **Verifica pagina** → **Avvia**.

Guida completa (uso, pubblicazione, Chrome vs Firefox): [docs/GUIDA.md](docs/GUIDA.md).

## Struttura del repository
```
extension/    l'estensione Chrome (manifest, background, pannello, lib/ = logica pura testabile, recipes/ = ricette di fabbrica)
recipes/      ricette JSON sorgente (selettori del portale), servite agli utenti da GitHub
index.json    indice delle ricette con SHA-256 e firma ECDSA (generato da tools/publish.mjs)
tools/        keygen.mjs e publish.mjs (firma delle ricette: solo maintainer)
tests/        test unitari (node:test), fixture anonime, test end-to-end con Chrome reale
dev/          sito-prova/: portale finto per provare l'estensione in locale
docs/         guide: uso/pubblicazione (GUIDA.md) e manutenzione (MANUTENZIONE.md)
```

## Sviluppo
```bash
node --test tests/unit.test.mjs tests/coge.test.mjs tests/fornitori.test.mjs
```
(Con Node 24 `node --test tests/` non funziona: vanno elencati i file.)
Dopo ogni modifica al codice, in `chrome://extensions` premi ↻ sull'estensione.
Il test end-to-end (`tests/e2e`) richiede Chrome e la chiave privata del maintainer: vedi [docs/MANUTENZIONE.md](docs/MANUTENZIONE.md).

## Il portale è cambiato, cosa faccio?
Se il pannello «Verifica pagina» mostra ❌ su un campo, il selettore nella ricetta va aggiornato: apri una
*issue* «Il portale è cambiato» oppure proponi una pull request su `recipes/<comma>.json` (dettagli in [CONTRIBUTING.md](CONTRIBUTING.md)).
La pubblicazione firmata la fa il maintainer, così gli utenti ricevono solo ricette approvate.

## Sicurezza e dati
- Non inserire **mai** dati reali (codici fiscali, importi, file del gestionale) in issue, PR, test o fixture.
- L'estensione scarta ricette con hash o firma ECDSA P-256 non validi, con schema sconosciuto o con versione non più recente.
- La chiave privata di firma non è in questo repo.

## Licenza
[MIT](LICENSE)
