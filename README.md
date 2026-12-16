# Ahnenwerk

Ahnenwerk ist eine deutschsprachige Stammbaum-Anwendung. Im Arbeitsplatz liegen
das Personenverzeichnis, der Gesamtbaum und der Steckbrief nebeneinander. Auf
kleinen Bildschirmen öffnen sich Liste und Steckbrief als eigene Flächen.
Ein Klick auf eine Person zeigt ihren Steckbrief. Mit **Fokussieren** wechselst
du die Bezugsperson. Änderungen werden in IndexedDB im aktuellen Browserprofil
gespeichert. Der Speicherstatus steht unter dem Baum.

[Ahnenwerk im Browser öffnen](https://sl3ndrr.github.io/Ahnenwerk/)

## Lokal starten

Mit Node.js 26 LTS im Projektordner. Die genaue Node-Version für CI steht in
`.node-version`. Installiere vor der ersten Einrichtung die in `package.json`
unter `packageManager` angegebene npm-Version.

```sh
npm install --global npm@12.2.3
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
Mit `AHNENWERK_PREVIOUS_DIST` lässt sich ein weiterer Produktionsbuild für den
Vergleich angeben. Der Test öffnet dessen gespeicherten Baum unter derselben URL
im neuen Build und prüft Änderungen sowie den Import des alten Backups.

## GitHub Pages

Der Workflow baut und testet Pull Requests für `main` und Pushes auf `main`.
Nach einem erfolgreichen Push auf `main` veröffentlicht er `dist/` über GitHub
Pages. Die Veröffentlichungsquelle steht in den Repository-Einstellungen unter
**Pages → Build and deployment → Source** auf **GitHub Actions**.

## Mitwirkende

- [sl3ndrr](https://github.com/sl3ndrr)
- [Codex](https://github.com/codex) hat diese README mit erstellt.
