// Testi dei simboli "i" del pannello. Una voce per ogni procedura; la chiave coincide con data-help in sidepanel.html.
// Formato di `testo`: stringa = paragrafo, array di stringhe = elenco puntato. Solo testo semplice (niente HTML).

export const HELP = {
  ricetta: {
    titolo: 'Ricetta',
    testo: [
      'Una ricetta è l\'istruzione che dice all\'estensione come compilare uno specifico form del portale Morosità: quali campi riempire, in che ordine e come riconoscere l\'esito.',
      [
        'Comma 1: pagamenti oltre 5.000 €.',
        'Comma 1-bis: stipendi oltre 2.500 €.',
        'Comma 1-ter: professionisti, importi fino a 5.000 €.',
      ],
      'Scegli la ricetta uguale al form che hai aperto sul portale: se non coincidono, "Verifica pagina" lo segnala.',
    ],
  },
  aggiornamenti: {
    titolo: 'Controlla aggiornamenti',
    testo: [
      'Quando il portale cambia (un campo cambia nome, un pulsante si sposta) basta aggiornare la ricetta: l\'estensione la scarica da sola ogni 30 minuti e controlla che sia autentica (firma digitale) prima di usarla.',
      'Il pulsante "Controlla aggiornamenti" fa la stessa cosa subito. Se una ricetta nuova dà problemi, "Ripristina precedente" torna a quella di prima.',
    ],
  },

  coge: {
    titolo: 'Importa file',
    testo: [
      'Qui scegli il file con i soggetti da verificare. Il punto di ingresso è uno solo: l\'estensione guarda il contenuto, capisce di che tipo di file si tratta e lo importa nel modo giusto.',
      [
        'File COGE (File_Massivo….txt o IRMEQS….txt) ed elenco fornitori (.xlsx): compaiono i controlli sulle righe, puoi togliere quelle che non vanno, preparare le righe per "Avvia" e creare il file IRMEQS….txt per l\'invio massivo ad Agenzia delle Entrate-Riscossione.',
        'CSV già pronto (es. 0,F,CODICEFISCALE,STIPENDIO,2587,99): le righe sono subito pronte per "Avvia".',
      ],
      'Sotto il selettore leggi sempre come è stato riconosciuto il file. Tutto avviene sul tuo computer: nessun dato viene inviato in rete.',
    ],
  },
  cogeFile: {
    titolo: 'Quale file scegliere',
    testo: [
      'File COGE: quello esportato dal gestionale, che si chiama File_Massivo seguito da molte cifre (es. File_Massivo12051130401370671047.txt). Vanno bene anche i file già corretti: IRMEQS….txt. Se ha problemi di struttura (righe di lunghezza sbagliata, testa o coda mancanti) compare un errore in rosso e non si può proseguire: va riesportato da COGE.',
      'Elenco fornitori in formato .xlsx (es. Fornitori.xlsx). Le colonne sono riconosciute dal nome: "N. Documento", "Codice Fiscale", "Totale importi dettaglio" (obbligatorie), "Partita IVA", "Business Partner", "Attivo", "Anno" (facoltative). Si usa il codice fiscale; se differisce dalla partita IVA la riga è segnata con ⚠. L\'xlsx non contiene i dati di testata del flusso: controlla Anno e Data e scegli tu il contatore.',
      'CSV già pronto per il runner (.csv o .txt), una riga per soggetto, senza intestazione, separatore virgola o punto e virgola. Colonne:',
      ['1 = numero riga', '2 = tipo soggetto (F persona fisica, G giuridica)', '3 = codice fiscale', '4 = identificativo pagamento (es. STIPENDIO)', '5 = euro', '6 = centesimi'],
      'Un file che non è né COGE né xlsx viene letto come CSV: se le righe non hanno questa forma compare un avviso.',
    ],
  },
  cogeTipologia: {
    titolo: 'Tipologia di verifica',
    testo: [
      'Dipende dal titolo giuridico del pagamento e dall\'importo. Va scritta in ogni riga del file (campo H, posizione 65) e il file deve contenerne una sola:',
      [
        'Comma 1-ter: importi fino a 5.000 €. È quella predefinita. Per questo comma, all\'invio sul portale va spuntato "Accetto".',
        'Comma 1-bis: importi oltre 2.500 €, solo persone fisiche.',
        'Comma 1: importi oltre 5.000 €.',
      ],
      'Se un importo non rispetta la soglia scelta, la riga viene segnalata con ⚠. Cambiando tipologia i controlli si ricalcolano subito.',
    ],
  },
  cogePagamento: {
    titolo: 'Tipo di pagamento',
    testo: [
      'Il file COGE non dice se la riga è uno stipendio o una fattura. Scegli qui il testo che verrà scritto nella quarta colonna delle righe per "Avvia" (STIPENDIO o FATTURA), uguale per tutte le righe del file.',
      'Serve solo per le righe del runner: non cambia il file IRMEQS.',
    ],
  },
  cogeContatore: {
    titolo: 'Contatore del file',
    testo: [
      'È il numero progressivo del flusso, le ultime 10 cifre del nome: in IRMEQS20260000000009.txt il contatore è 9.',
      'È precompilato con il numero letto nel file, ma puoi cambiarlo (es. 20 → IRMEQS20260000000020.txt). Viene riscritto anche dentro il file, in testa e in coda, così nome e contenuto coincidono come richiede il portale.',
      'Il manuale AdER chiede che sia univoco nell\'anno: usa un numero mai inviato prima. Valori ammessi da 1 a 9.999.999.999.',
    ],
  },
  cogeControlli: {
    titolo: 'Controlli sulle righe',
    testo: [
      'Ogni riga viene controllata prima di creare qualsiasi file. Le righe con ⚠ hanno almeno uno di questi problemi:',
      [
        'importo fuori dalla soglia della tipologia scelta;',
        'codice fiscale non valido (carattere di controllo errato) o partita IVA senza 11 cifre;',
        'importo assente o zero;',
        'tipo soggetto non valido; per il comma 1-bis, soggetto che non sia persona fisica con CF di 16 caratteri.',
      ],
      'Passa il mouse sul ⚠ per leggere il motivo. Le segnalazioni non bloccano nulla: decidi tu quali righe tenere.',
    ],
  },
  cogeSelezione: {
    titolo: 'Togliere le righe che non vanno',
    testo: [
      'Solo le righe con la casella spuntata finiscono nei file e nelle righe per "Avvia". Puoi:',
      [
        '"Escludi le righe con problemi": toglie la spunta a tutte le righe con ⚠;',
        'spuntare o togliere la spunta a mano, riga per riga;',
        '"Seleziona tutte" / "Nessuna" per ripartire da capo.',
      ],
      'Le righe non spuntate non vanno perse: scarica "Righe escluse" e le ritrovi in un file COGE da usare più avanti.',
    ],
  },
  cogeRunner: {
    titolo: 'Usa nel runner',
    testo: [
      'Prende le righe spuntate e le prepara per "Avvia", già nel formato giusto (es. 0,F,CODICEFISCALE,STIPENDIO,2587,99): le ritrovi poco sotto, in "Righe pronte per Avvia". Poi vai su "Verifica pagina" e "Avvia" come al solito.',
      'Finché non premi questo pulsante le righe di un file COGE o xlsx non sono pronte: così hai il tempo di controllarle e togliere quelle che non vanno.',
      'Attenzione alla ricetta: deve corrispondere alla tipologia scelta (1-ter → comma 1-ter, ecc.). Se non coincide ti avvisiamo.',
    ],
  },
  cogeIrmeqs: {
    titolo: 'Scarica IRMEQS',
    testo: [
      'Crea il file per l\'invio massivo con le sole righe spuntate: nome IRMEQSAAAANNNNNNNNNN.txt, flag di tipologia scritto in ogni riga, importi con gli zeri iniziali, testa e coda ricalcolate.',
      'Caricalo sul portale AdER con la funzione "Invio Flussi". Per il comma 1-ter ricordati di spuntare "Accetto" in fase di invio.',
    ],
  },
  cogeScartati: {
    titolo: 'Righe escluse',
    testo: [
      'Salva le righe non spuntate in un nuovo file COGE valido (File_Massivo_scartati_….txt).',
      'Per rielaborarle in seguito, ricaricalo con lo stesso selettore di file: per esempio con la tipologia "comma 1" se erano escluse perché superavano i 5.000 €.',
    ],
  },

  csv: {
    titolo: 'Righe pronte per Avvia',
    testo: [
      'Sono i soggetti che "Avvia" verificherà sul portale, uno per riga: l\'anteprima mostra le prime cinque. Arrivano qui:',
      [
        'subito, se hai scelto un CSV già pronto;',
        'dopo "Usa nel runner", se hai scelto un file COGE o un elenco fornitori xlsx;',
        'da "Oppure incolla le righe", se preferisci incollarle a mano.',
      ],
      'Esempio di riga: 0,F,RSSMRA85T10A562S,STIPENDIO,2587,99 (numero riga, F/G, codice fiscale, identificativo pagamento, euro, centesimi).',
    ],
  },
  csvPartenza: {
    titolo: 'Parti dalla riga',
    testo: [
      'Per riprendere un lavoro interrotto: scrivi il numero della prima riga da elaborare (la numerazione parte da 1) e le precedenti vengono ignorate.',
    ],
  },

  esecuzione: {
    titolo: 'Esecuzione',
    testo: [
      'Prima di avviare, apri nella scheda attiva il form di ricerca giusto del portale (dopo aver fatto il login). L\'estensione compila una riga alla volta, preme "Verifica" e legge l\'esito.',
      [
        'Soggetto non inadempiente: passa da sola alla riga successiva.',
        'Richiesta di "confermare i dati dei documenti": preme da sola il pulsante di conferma e legge l\'esito che segue. Se la richiesta si ripete, si ferma.',
        'Inadempiente, errore del portale o esito sconosciuto: si ferma e ti avvisa, perché serve un intervento manuale.',
      ],
      'Al primo avvio Chrome chiede il permesso di operare sul sito del portale: serve solo per compilare il form.',
    ],
  },
  verifica: {
    titolo: 'Verifica pagina',
    testo: [
      'Controlla, senza compilare nulla, che la scheda attiva contenga il form giusto e che tutti i campi vengano trovati: ✅ trovato, ❌ non trovato.',
      'Se compare un ❌ il portale potrebbe essere cambiato: premi "Controlla aggiornamenti" nel passo Ricetta e riprova.',
    ],
  },
  pausa: {
    titolo: 'Pausa, Riprendi e Salta riga',
    testo: [
      'Quando l\'esecuzione si ferma (badge PAUS) leggi il messaggio nel riquadro colorato, gestisci il caso a mano sul portale e torna al form di ricerca.',
      [
        'Riprendi: continua. Dopo un inadempiente o un errore passa alla riga successiva; se la pagina era sbagliata riprova la stessa riga.',
        'Salta riga: ignora la riga corrente e passa alla successiva.',
        'Stop: termina la sessione; i risultati restano scaricabili.',
      ],
    ],
  },
  risultati: {
    titolo: 'Risultati',
    testo: [
      'Durante il lavoro vedi riga corrente, avanzamento e conteggio degli esiti. A fine giro "Scarica risultati (CSV)" salva riga, codice fiscale, importo, esito e ora.',
      '"Nuova sessione" azzera il log e i risultati per ricominciare.',
    ],
  },

  impostazioni: {
    titolo: 'Impostazioni',
    testo: [
      'Indirizzo del file index.json da cui l\'estensione scarica le ricette aggiornate. È già impostato: modificalo solo se te lo chiede chi gestisce le ricette.',
      'Le ricette sono solo dati firmati: non eseguono codice e non inviano i tuoi file da nessuna parte.',
    ],
  },
};
