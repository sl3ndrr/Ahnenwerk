# Ahnenwerk

Ahnenwerk ist eine deutschsprachige Stammbaum-Anwendung. Im Arbeitsplatz liegen
das Personenverzeichnis, der Gesamtbaum und der Steckbrief nebeneinander. Auf
kleinen Bildschirmen öffnen sich Liste und Steckbrief als eigene Flächen.
Ein Klick auf eine Person zeigt ihren Steckbrief. Mit **Fokussieren** wechselst
du die Bezugsperson. Änderungen werden in IndexedDB im aktuellen Browserprofil
gespeichert. Der Speicherstatus steht unter dem Baum.

[Ahnenwerk im Browser öffnen](https://sl3ndrr.github.io/Ahnenwerk/)

## Lokal starten

Mit Node.js 24 im Projektordner

```sh
npm ci
npm run dev
```

Beim Erststart erscheint eine Beispielfamilie. **Demo leeren** legt einen leeren
Stammbaum an. Mit **Erste Person anlegen** erfasst du den ersten Eintrag und setzt
damit den Fokus. Unter **Beispiele** kannst du weitere Bäume vor der Übernahme
ansehen.

Unter **Import / Export** kannst du ein vollständiges JSON-Backup mit Fotos und
Fokus herunterladen. Eine geprüfte Datei erscheint zunächst in der Vorschau.
**Backup übernehmen** ersetzt den aktuellen Baum.

## Prüfen

```sh
npm test
npm run build
npx playwright install chromium
npm run e2e
```

Der Build liegt in `dist/` und verwendet relative Assetpfade, damit er auch unter
einem Pfad wie `/Ahnenwerk/` funktioniert.

Für die beiden Upgrade-Tests setze `AHNENWERK_PHASE1_DIST` auf den absoluten Pfad
zu einem separaten Build von Commit `7b1af49`. Die Tests legen den Baum über die
Phase-1-Oberfläche an und wechseln den Build anschließend auf derselben URL.

## GitHub Pages

Der Workflow baut und testet Pull Requests für `main` und Pushes auf `main`.
Nach einem erfolgreichen Push auf `main` veröffentlicht er `dist/` über GitHub
Pages. Die Veröffentlichungsquelle steht in den Repository-Einstellungen unter
**Pages → Build and deployment → Source** auf **GitHub Actions**.

## Mitwirkende

- [sl3ndrr](https://github.com/sl3ndrr)
- [Codex](https://github.com/codex) hat diese README mit erstellt.
