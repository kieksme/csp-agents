---
name: report-it-issue
description: Meldet IT-Probleme oder -Bedarfe (Hardware, Zugänge/Accounts, Lizenzen, Störungen, Sonstiges) an die interne IT. Nutzen, wenn der Nutzer ein IT-Problem schildert oder etwas von der IT braucht, z. B. ein Teams-Team, Lizenz, Account oder neue Hardware.
---

# IT-Problem melden

Nutze das MCP-Tool `report-it-issue` des Servers `it-issue-report`, um das Formular vorzubefüllen. Das Absenden erfolgt über `submit-it-issue`.

## Vorgehen

1. Aus dem Gespräch ableiten: `category` (`Hardware`, `Zugänge/ Accounts`, `Lizenzen`, `Störungen`, `Sonstiges`), `categoryDetail` (z. B. "Teams"), `subject`, `urgency` (`Niedrig`, `Medium`, `Hoch`, `Kritisch`; Default `Medium`) und `description` (Was/Warum/Wer/Wann/Wo/Auswirkung).
2. `report-it-issue` mit den abgeleiteten Werten aufrufen; fehlende Angaben leer lassen statt zu raten.
3. `submit-it-issue` nur aufrufen, wenn der Nutzer das Absenden ausdrücklich bestätigt hat.

## Datenschutz

Keine Passwörter, Tokens oder unnötige personenbezogene Daten in die Beschreibung übernehmen.
