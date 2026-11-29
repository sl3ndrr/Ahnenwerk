# Ahnenwerk

Ahnenwerk ist eine deutschsprachige Stammbaum-Anwendung. In Phase 1 kannst du
Personen suchen, anlegen, umbenennen und als Fokus auswählen. Die Änderungen
werden automatisch in IndexedDB im aktuellen Browserprofil gespeichert.

## Lokal starten

Mit Node.js 24 im Projektordner:

```sh
npm ci
npm run dev
```

Beim Erststart erscheint eine Beispielfamilie. **Demo leeren** legt einen leeren
Stammbaum an. Über **Person anlegen** erfasst du den ersten Eintrag und setzt
damit den Fokus. Der Speicherstatus steht in der Kopfleiste.

```sh
npm test
npm run build
```

Der Build liegt in `dist/` und verwendet relative Assetpfade, damit er auch unter
einem Pfad wie `/Ahnenwerk/` funktioniert.

## Mitwirkende

- [sl3ndrr](https://github.com/sl3ndrr)
- [Codex](https://github.com/codex) hat diese README mit erstellt.
