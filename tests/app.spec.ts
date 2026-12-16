import { expect, test as base } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { FamilyDocument, LocalMeta, Person } from '../src/domain/model'
import { startSite } from './serve.mjs'
import { phase3Family } from './phase3-fixtures'

const phaseOne = process.env.AHNENWERK_PHASE1_DIST
const previousBuild = process.env.AHNENWERK_PREVIOUS_DIST
const screenshots = process.env.AHNENWERK_SCREENSHOTS
const phase3Screenshots = process.env.AHNENWERK_PHASE3_SCREENSHOTS
const test = base.extend<object, { siteUrl: string }>({
  siteUrl: [async ({}, use) => {
    const site = await startSite()
    try { await use(site.url) } finally { await site.close() }
  }, { scope: 'worker' }],
  baseURL: async ({ siteUrl }, use) => { await use(siteUrl) },
})

async function stored(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('ahnenwerk', 1)
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    try {
      const tx = db.transaction(['meta', 'persons', 'unions', 'childLinks', 'portraits'], 'readonly')
      const read = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const [meta, persons, unions, links, portraits] = await Promise.all([
        read<LocalMeta>(tx.objectStore('meta').get('active')), read<Person[]>(tx.objectStore('persons').getAll()),
        read(tx.objectStore('unions').getAll()), read(tx.objectStore('childLinks').getAll()),
        read<{ personId: string; blob: Blob }[]>(tx.objectStore('portraits').getAll()),
      ])
      return { meta, persons, unions, links, portraits: portraits.map(row => ({ id: row.personId, size: row.blob.size, type: row.blob.type })) }
    } finally { db.close() }
  })
}

const inspector = (page: Page) => page.getByRole('complementary', { name: 'Inspektor' })
const directory = (page: Page) => page.getByRole('region', { name: 'Personenverzeichnis' })
const card = (page: Page, name: string) => page.locator('.graph-stage').getByRole('button', { name, exact: true })
const saveStatus = (page: Page) => page.locator('.storage-status')
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const openTransfer = (page: Page) => page.getByRole('button', { name: 'Import / Export' }).click()

async function select(page: Page, name: string) {
  await directory(page).getByRole('button', { name: new RegExp(name) }).click()
  await expect(inspector(page).getByRole('heading', { name, exact: true })).toBeVisible()
}

async function edit(page: Page) {
  await inspector(page).getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  return dialog(page, 'Person bearbeiten')
}

async function add(page: Page, given: string, family: string) {
  await page.getByRole('button', { name: 'Erste Person anlegen' }).click()
  const form = dialog(page, 'Neue Person')
  await form.getByLabel('Vorname').fill(given)
  await form.getByLabel('Nachname').fill(family)
  await form.getByRole('button', { name: 'Übernehmen', exact: true }).click()
  await expect(saveStatus(page)).toHaveText('Gespeichert')
}

async function exportDocument(page: Page): Promise<FamilyDocument> {
  await openTransfer(page)
  const transfer = dialog(page, 'Import / Export')
  const download = page.waitForEvent('download')
  await transfer.getByRole('button', { name: 'JSON herunterladen' }).click()
  const path = await (await download).path()
  const document = JSON.parse(await readFile(path, 'utf8')) as FamilyDocument
  await transfer.getByRole('button', { name: 'Schließen', exact: true }).click()
  return document
}

function jsonFile(document: unknown) {
  return { name: 'stammbaum.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(document)) }
}

test('ELK-Gesamtbaum, Liste, Auswahl und expliziter Fokus', async ({ page }) => {
  const requests: string[] = []
  const failures: string[] = []
  page.on('request', request => requests.push(request.url()))
  page.on('pageerror', error => failures.push(error.message))
  await page.goto('./')
  await expect(page.locator('.graph-card')).toHaveCount(12)
  await expect(page.locator('.edge polyline').first()).toHaveAttribute('points', /\d,\d.* \d/)
  await expect(inspector(page).getByRole('heading', { name: 'Ida Hartmann' })).toBeVisible()
  await select(page, 'Leo Hartmann')
  await expect(card(page, 'Leo Hartmann')).toHaveAttribute('aria-pressed', 'true')
  await expect(card(page, 'Ida Hartmann').locator('.card-focus')).toBeVisible()
  await card(page, 'Marta Hartmann').click()
  await expect(inspector(page).getByRole('heading', { name: 'Marta Hartmann' })).toBeVisible()
  await card(page, 'Leo Hartmann').click()
  await expect(inspector(page).getByRole('heading', { name: 'Leo Hartmann' })).toBeVisible()
  await expect(page.locator('.status-bar')).toContainText('Fokus · Ida Hartmann')
  expect((await stored(page)).meta).toMatchObject({ focusId: 'p_ida', revision: 0 })
  await inspector(page).getByRole('button', { name: 'Fokussieren' }).click()
  await expect(saveStatus(page)).toHaveText('Gespeichert')
  await expect(card(page, 'Leo Hartmann').locator('.card-focus')).toBeVisible()
  const before = await page.locator('.graph-stage > g').getAttribute('transform')
  await page.getByRole('button', { name: 'Vergrößern' }).click()
  await expect(page.locator('.graph-stage > g')).not.toHaveAttribute('transform', before!)
  await page.getByRole('button', { name: 'Alles zeigen' }).click()
  await expect(page.locator('.graph-stage > g')).toHaveAttribute('transform', before!)
  const stage = (await page.locator('.graph-stage').boundingBox())!
  await page.mouse.move(stage.x + 12, stage.y + 100)
  await page.mouse.down()
  await page.mouse.move(stage.x + 65, stage.y + 125, { steps: 3 })
  await page.mouse.up()
  await expect(page.locator('.graph-stage > g')).not.toHaveAttribute('transform', before!)
  await page.reload()
  await expect(page.locator('.status-bar')).toContainText('Fokus · Leo Hartmann')
  await page.evaluate(() => document.fonts.ready.then(() => true))
  const assets = requests.filter(url => /\.(ttf|js|css)$/.test(url))
  expect(assets.some(url => /elk-worker/.test(url))).toBe(true)
  for (const font of ['InstrumentSans-Regular', 'InstrumentSans-Semibold', 'Newsreader-Semibold']) {
    expect(assets.some(url => url.includes(font) && url.startsWith(new URL(page.url()).origin + '/Ahnenwerk/'))).toBe(true)
  }
  expect(requests.filter(url => url.startsWith('http')).every(url => new URL(url).origin === new URL(page.url()).origin)).toBe(true)
  expect(failures).toEqual([])
  expect((await page.request.get('/')).status()).toBe(404)
})

test('Profil, lokales Foto, Rückgängig und vollständige JSON-Rundreise', async ({ page }) => {
  await page.goto('./')
  await select(page, 'Leo Hartmann')
  const form = await edit(page)
  await expect(form.getByLabel('Vorname')).toBeFocused()
  await form.getByLabel('Geburtsdatum').fill('ca. 2001')
  await expect.poll(async () => (await stored(page)).persons.find(person => person.id === 'p_leo')?.birth.date)
    .toEqual({ precision: 'circa', year: 2001 })
  await form.getByLabel('Geburtsort').fill('Köln')
  await form.getByLabel('Geburtsname').fill('Krämer')
  await form.getByLabel('Beruf').fill('Bibliothekar')
  await form.getByLabel('Biografie', { exact: true }).fill('Eine **Biografie**. <img src="https://example.invalid/x">')
  await form.getByLabel('Biografie Vorschau').click()
  await expect(form.locator('.markdown strong')).toHaveText('Biografie')
  await expect(form.locator('.markdown img')).toHaveCount(0)
  await form.getByLabel('Notizen', { exact: true }).fill('Eine private Notiz')
  await form.getByRole('button', { name: '+ Zusatzfeld' }).click()
  await form.getByLabel('Feldname').fill('Archivsignatur')
  await form.getByLabel('Wert', { exact: true }).fill('KÖ-19')
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 64
    const context = canvas.getContext('2d')!
    context.fillStyle = '#0d6f67'
    context.fillRect(0, 0, 96, 64)
    context.fillStyle = '#e5b175'
    context.fillRect(30, 12, 30, 40)
    return canvas.toDataURL().split(',')[1]
  })
  await form.getByLabel('Profilfoto').setInputFiles({ name: 'portrait.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(form.getByRole('button', { name: 'Foto entfernen' })).toBeVisible()
  await form.getByRole('button', { name: 'Übernehmen', exact: true }).click()
  await expect(saveStatus(page)).toHaveText('Gespeichert')
  await expect(inspector(page)).toContainText('ca. 2001 · Köln')
  await expect(inspector(page)).toContainText('Archivsignatur')
  await expect(inspector(page).locator('.profile-main img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/)
  if (screenshots) await page.screenshot({ path: resolve(screenshots, 'profil-mit-foto.png') })

  await inspector(page).getByRole('button', { name: '+ Elternteil' }).click()
  const relation = dialog(page, 'Elternteil hinzufügen')
  await relation.getByRole('combobox', { name: 'Vorhandene Person', exact: true }).selectOption('p_ada')
  await relation.getByLabel('Elternschaft').selectOption('foster')
  await relation.getByLabel('Rolle').selectOption('mother')
  await relation.getByRole('button', { name: 'Übernehmen', exact: true }).click()
  await expect(inspector(page)).toContainText('Mutter · Pflege')
  await expect(saveStatus(page)).toHaveText('Gespeichert')
  await page.getByRole('button', { name: /Rückgängig/ }).click()
  await expect(inspector(page)).not.toContainText('Mutter · Pflege')
  await expect(saveStatus(page)).toHaveText('Gespeichert')

  await page.reload()
  await directory(page).getByRole('searchbox').fill('Koln Kramer')
  await expect(directory(page)).toContainText('1 Treffer')
  await select(page, 'Leo Hartmann')
  await expect(inspector(page)).toContainText('KÖ-19')
  await expect(inspector(page)).toContainText('Eine private Notiz')
  const original = await exportDocument(page)
  expect(original.focusId).toBe('p_ida')
  expect(original.portraits).toHaveLength(1)
  expect(original.portraits[0]).toMatchObject({ personId: 'p_leo', width: 64, height: 64, mime: 'image/jpeg' })
  expect((await stored(page)).portraits[0]).toMatchObject({ id: 'p_leo', type: 'image/jpeg' })

  await page.getByRole('button', { name: 'Stammbaum leeren', exact: true }).click()
  await dialog(page, 'Stammbaum leeren').getByRole('button', { name: 'Stammbaum endgültig leeren' }).click()
  await expect(saveStatus(page)).toHaveText('Gespeichert')
  await openTransfer(page)
  const transfer = dialog(page, 'Import / Export')
  await transfer.getByLabel('JSON-Datei prüfen').setInputFiles(jsonFile({
    ...original, portraits: [{ ...original.portraits[0], width: 63, height: 63 }],
  }))
  await expect(transfer.getByRole('alert')).toContainText('JPEG-Maße')
  expect((await stored(page)).persons).toHaveLength(0)
  await transfer.getByLabel('JSON-Datei prüfen').setInputFiles(jsonFile(original))
  await expect(transfer.getByRole('region', { name: 'Vorschau' })).toContainText('12 Personen · 1 Foto')
  expect((await stored(page)).persons).toHaveLength(0)
  await transfer.getByRole('button', { name: 'Backup übernehmen' }).click()
  await expect(saveStatus(page)).toHaveText('Gespeichert')
  await page.reload()
  expect(await exportDocument(page)).toEqual(original)
})

test('Fehlerhafte Importe und verworfene Beispiele ändern den eigenen Baum nicht', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Demo leeren' }).click()
  await add(page, 'Eigener', 'Baum')
  const initial = await stored(page)
  const original = await exportDocument(page)
  const id = original.focusId!
  const cases = [
    { document: { ...original, schemaVersion: 2 }, expected: /schemaVersion/ },
    { document: { ...original, childLinks: [{ unionId: 'u_missing', childId: id }] }, expected: /u_missing/ },
    { document: { ...original, portraits: [{ personId: id, width: 1, height: 1, mime: 'image/jpeg', base64: 'YWJjZA==' }] }, expected: /portraits\[.*\]\.base64/ },
    { document: { ...original,
      persons: [...original.persons, { ...original.persons[0], id: 'p_cycle' }],
      unions: [{ id: 'u_first', type: 'parentage', parents: [{ personId: id, kind: 'biological', role: 'parent' }] },
        { id: 'u_second', type: 'parentage', parents: [{ personId: 'p_cycle', kind: 'adoptive', role: 'parent' }] }],
      childLinks: [{ unionId: 'u_first', childId: 'p_cycle' }, { unionId: 'u_second', childId: id }],
    }, expected: /Abstammungszyklus/ },
  ]
  await openTransfer(page)
  const transfer = dialog(page, 'Import / Export')
  for (const { document, expected } of cases) {
    await transfer.getByLabel('JSON-Datei prüfen').setInputFiles(jsonFile(document))
    await expect(transfer.getByRole('alert')).toContainText(expected)
    await expect(transfer.getByRole('button', { name: 'Backup übernehmen' })).toHaveCount(0)
    expect(await stored(page)).toEqual(initial)
  }
  await transfer.getByRole('button', { name: 'Schließen', exact: true }).click()
  await page.getByRole('button', { name: 'Beispiele' }).click()
  const examples = dialog(page, 'Beispiele')
  for (const name of ['Familie Hartmann', 'Patchworkfamilie', 'Vier Generationen']) {
    await examples.getByRole('button', { name, exact: true }).click()
    await expect(examples.getByRole('heading', { name: `Vorschau · ${name}` })).toBeVisible()
    expect(await stored(page)).toEqual(initial)
    await examples.getByRole('button', { name: 'Vorschau verwerfen' }).click()
  }
  await page.keyboard.press('Escape')
  await page.reload()
  expect(await stored(page)).toEqual(initial)
  await expect(inspector(page).getByRole('heading', { name: 'Eigener Baum' })).toBeVisible()
  await page.getByRole('button', { name: 'Beispiele' }).click()
  await examples.getByRole('button', { name: 'Vier Generationen' }).click()
  await examples.getByRole('button', { name: 'Beispiel übernehmen' }).click()
  await expect(saveStatus(page)).toHaveText('Gespeichert')
  expect((await stored(page)).persons).toHaveLength(5)
  await expect(page.getByRole('button', { name: /Rückgängig/ })).toBeDisabled()
})

test('Ändert die Elternrolle eines Kindes, verknüpft eine neue Person atomar und löst die Episode getrennt', async ({ page }) => {
  await page.goto('./')
  await select(page, 'Leo Hartmann')
  await inspector(page).getByRole('button', { name: 'Elternrolle Paul Berger bearbeiten' }).click()
  const slot = dialog(page, 'Elternrolle bearbeiten')
  await slot.getByLabel('Elternschaft').selectOption('adoptive')
  await slot.getByRole('button', { name: 'Übernehmen', exact: true }).click()
  await expect(inspector(page)).toContainText('Vater · Adoptiv')
  await select(page, 'Ida Hartmann')
  await expect(inspector(page)).toContainText('Vater · Biologisch')
  await inspector(page).getByRole('button', { name: '+ Partner:in' }).click()
  const relation = dialog(page, 'Partner:in hinzufügen')
  await relation.getByLabel('Neu anlegen').check()
  await relation.getByLabel('Vorname').fill('Alex')
  await relation.getByLabel('Nachname').fill('Morgen')
  await relation.getByLabel('Form').selectOption('marriage')
  await relation.getByLabel('Status').selectOption('divorced')
  await relation.getByLabel('Beginn').fill('2018')
  await relation.getByLabel('Ende').fill('ca. 2021')
  await relation.getByRole('button', { name: 'Übernehmen', exact: true }).click()
  await expect(inspector(page)).toContainText('Ehe · Geschieden · 2018 – ca. 2021')
  await expect(saveStatus(page)).toHaveText('Gespeichert')
  const before = await stored(page)
  expect(before.persons.some(person => person.givenName === 'Alex')).toBe(true)
  await inspector(page).getByRole('button', { name: 'Partnerschaft mit Alex Morgen bearbeiten' }).click()
  const episode = dialog(page, 'Partnerschaft bearbeiten')
  await episode.getByRole('button', { name: 'Beziehung lösen' }).click()
  await episode.getByRole('button', { name: 'Lösen bestätigen' }).click()
  await expect(saveStatus(page)).toHaveText('Gespeichert')
  const after = await stored(page)
  expect(after.unions).toHaveLength(before.unions.length - 1)
  expect(after.persons).toEqual(before.persons)
})

test('Tabs erkennen den Revisionskonflikt und behalten den exportierbaren Entwurf', async ({ page, context }) => {
  await page.goto('./')
  const other = await context.newPage()
  await other.goto(page.url())
  await expect(saveStatus(other)).toHaveText('Gespeichert')
  await page.getByRole('textbox', { name: 'Baumname' }).fill('Aus Tab eins')
  await page.getByRole('textbox', { name: 'Baumname' }).press('Tab')
  await expect(saveStatus(page)).toHaveText('Gespeichert')
  await other.getByRole('textbox', { name: 'Baumname' }).fill('Entwurf aus Tab zwei')
  await other.getByRole('textbox', { name: 'Baumname' }).press('Tab')
  await expect(other.getByRole('alert')).toContainText('Ein anderer Tab')
  await expect(saveStatus(other)).toHaveText('Ungespeichert')
  await expect(other.getByRole('button', { name: /Rückgängig/ })).toBeDisabled()
  const download = other.waitForEvent('download')
  await other.getByRole('button', { name: 'Entwurf herunterladen' }).click()
  expect(JSON.parse(await readFile(await (await download).path(), 'utf8')).title).toBe('Entwurf aus Tab zwei')
  expect((await stored(page)).meta.title).toBe('Aus Tab eins')
  await other.getByRole('button', { name: 'Neu laden' }).click()
  await expect(other.getByRole('textbox', { name: 'Baumname' })).toHaveValue('Aus Tab eins')
})

test('Formularentwurf, gebündeltes Rückgängig und Plausibilitätssprung', async ({ page }) => {
  await page.goto('./')
  await select(page, 'Leo Hartmann')
  let form = await edit(page)
  await form.getByLabel('Geburtsdatum').fill('31.02.1990')
  await expect(form.getByRole('alert')).toContainText('Gültiges Datum')
  await form.getByRole('button', { name: 'Übernehmen', exact: true }).click()
  await expect(form.getByLabel('Geburtsdatum')).toHaveValue('31.02.1990')
  expect((await stored(page)).persons.find(person => person.id === 'p_leo')?.birth.date).toEqual({ precision: 'year', year: 2000 })
  await form.getByLabel('Geburtsdatum').fill('1980')
  await form.getByRole('button', { name: 'Übernehmen', exact: true }).click()
  await expect(saveStatus(page)).toHaveText('Gespeichert')
  await page.getByRole('button', { name: /Plausibilität [1-9]/ }).click()
  await dialog(page, 'Plausibilität').getByRole('button', { name: /Marta Hartmann.*unter 13/ }).click()
  form = dialog(page, 'Person bearbeiten')
  await expect(form.getByLabel('Geburtsdatum')).toBeFocused()
  await form.getByLabel('Vorname').fill('Leon')
  await form.getByLabel('Vorname').fill('Leonard')
  await form.getByRole('button', { name: 'Übernehmen', exact: true }).click()
  await expect(saveStatus(page)).toHaveText('Gespeichert')
  await page.getByRole('button', { name: /Rückgängig/ }).click()
  await expect(inspector(page).getByRole('heading', { name: 'Leo Hartmann' })).toBeVisible()
  await expect(inspector(page)).toContainText('1980')
})

test('Phase-1-Upgrade erhält echte Personen, IDs und Fokus am selben URL-Pfad', async ({ page }) => {
  test.skip(!phaseOne, 'AHNENWERK_PHASE1_DIST benötigt den unveränderten Phase-1-Build')
  const site = await startSite(phaseOne)
  try {
    await page.goto(site.url)
    await page.getByRole('button', { name: 'Demo leeren' }).click()
    for (const names of [['Alma', 'Eigen'], ['Bo', 'Eigen']]) {
      await page.getByRole('button', { name: 'Person anlegen' }).click()
      await page.getByLabel('Vorname', { exact: true }).fill(names[0])
      await page.getByLabel('Nachname', { exact: true }).fill(names[1])
      await page.getByRole('button', { name: 'Person speichern' }).click()
      await expect(saveStatus(page)).toHaveText('Gespeichert')
    }
    await page.getByRole('button', { name: /Bo Eigen/ }).click()
    await expect(page.getByRole('heading', { name: 'Bo Eigen' })).toBeVisible()
    await expect(saveStatus(page)).toHaveText('Gespeichert')
    const before = await stored(page)
    expect(before.persons).toHaveLength(2)
    expect(before.meta.focusId).toBe(before.persons.find(person => person.givenName === 'Bo')?.id)
    site.switchBuild(resolve('dist'))
    await page.reload()
    await expect(page).toHaveURL(site.url)
    await expect(inspector(page).getByRole('heading', { name: 'Bo Eigen' })).toBeVisible()
    await expect(page.locator('.graph-card')).toHaveCount(2)
    expect(await stored(page)).toEqual(before)
  } finally { await site.close() }
})

test('Phase-1-Upgrade erhält den ausdrücklich gespeicherten Leerstand', async ({ page }) => {
  test.skip(!phaseOne, 'AHNENWERK_PHASE1_DIST benötigt den unveränderten Phase-1-Build')
  const site = await startSite(phaseOne)
  try {
    await page.goto(site.url)
    await page.getByRole('button', { name: 'Demo leeren' }).click()
    await expect(saveStatus(page)).toHaveText('Gespeichert')
    const before = await stored(page)
    expect(before.meta).toMatchObject({ focusId: null, pristineDemo: false })
    expect(before.persons).toHaveLength(0)
    site.switchBuild(resolve('dist'))
    await page.reload()
    await expect(page).toHaveURL(site.url)
    await expect(page.getByRole('button', { name: 'Erste Person anlegen' })).toBeVisible()
    expect(await stored(page)).toEqual(before)
    await add(page, 'Erste', 'Person')
    await page.reload()
    await expect(inspector(page).getByRole('heading', { name: 'Erste Person' })).toBeVisible()
    expect((await stored(page)).meta.focusId).toMatch(/^p_/)
  } finally { await site.close() }
})

test('Build-Wechsel erhält den gespeicherten Baum und Backups des vorherigen Builds', async ({ page }) => {
  test.skip(!previousBuild, 'AHNENWERK_PREVIOUS_DIST benötigt den vorherigen Produktionsbuild')
  const site = await startSite(previousBuild)
  try {
    await page.goto(site.url)
    await select(page, 'Leo Hartmann')
    const form = await edit(page)
    await form.getByLabel('Beruf').fill('Bibliothekar')
    await form.getByRole('button', { name: 'Übernehmen', exact: true }).click()
    await expect(saveStatus(page)).toHaveText('Gespeichert')
    const previousBackup = await exportDocument(page)
    const previousStore = await stored(page)

    site.switchBuild(resolve('dist'))
    await page.reload()
    await expect(page).toHaveURL(site.url)
    await select(page, 'Leo Hartmann')
    await expect(card(page, 'Leo Hartmann')).toHaveAttribute('aria-pressed', 'true')
    await expect(inspector(page)).toContainText('Bibliothekar')
    expect(await stored(page)).toEqual(previousStore)
    expect(await exportDocument(page)).toEqual(previousBackup)

    const updatedForm = await edit(page)
    await updatedForm.getByLabel('Beruf').fill('Archivar')
    await updatedForm.getByRole('button', { name: 'Übernehmen', exact: true }).click()
    await expect(saveStatus(page)).toHaveText('Gespeichert')
    await page.reload()
    await select(page, 'Leo Hartmann')
    await expect(inspector(page)).toContainText('Archivar')

    await openTransfer(page)
    const transfer = dialog(page, 'Import / Export')
    await transfer.getByLabel('JSON-Datei prüfen').setInputFiles(jsonFile(previousBackup))
    await expect(transfer.getByRole('region', { name: 'Vorschau' })).toContainText('12 Personen')
    await transfer.getByRole('button', { name: 'Backup übernehmen' }).click()
    await expect(saveStatus(page)).toHaveText('Gespeichert')
    await page.reload()
    expect(await exportDocument(page)).toEqual(previousBackup)
  } finally { await site.close() }
})

test('Desktop-Panels, lokale Themes und Screenshots', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('./')
  await expect(page.locator('.graph-card')).toHaveCount(12)
  await select(page, 'Leo Hartmann')
  expect((await page.locator('.directory').boundingBox())?.width).toBe(248)
  expect((await inspector(page).boundingBox())?.width).toBe(312)
  await page.evaluate(() => document.fonts.ready.then(() => true))
  await expect(page.locator('.stage')).toHaveCSS('background-color', 'rgb(233, 238, 236)')
  if (screenshots) await page.screenshot({ path: resolve(screenshots, 'desktop-hell.png') })
  await page.getByLabel('Farbschema').selectOption('dark')
  await expect(page.locator('.stage')).toHaveCSS('background-color', 'rgb(18, 27, 28)')
  if (screenshots) await page.screenshot({ path: resolve(screenshots, 'desktop-dunkel.png') })
  await page.reload()
  await expect(page.getByLabel('Farbschema')).toHaveValue('dark')
})

for (const size of [{ width: 768, height: 1024 }, { width: 390, height: 844 }]) {
  test(`Drawer, Sheet und Formulare bei ${size.width}×${size.height}`, async ({ browser, siteUrl }) => {
    const context = await browser.newContext({ viewport: size, isMobile: true, hasTouch: true })
    try {
      const page = await context.newPage()
      await page.goto(siteUrl)
      await expect(page.locator('.graph-card')).toHaveCount(12)
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width)
      const listButton = page.getByRole('button', { name: 'Liste', exact: true })
      await listButton.tap()
      const drawer = dialog(page, 'Personen')
      await expect(drawer.getByRole('searchbox')).toBeFocused()
      await drawer.getByRole('searchbox').fill('Leo')
      if (screenshots) await page.screenshot({ path: resolve(screenshots, `${size.width}-drawer.png`) })
      await page.keyboard.press('Escape')
      await expect(listButton).toBeFocused()
      await listButton.tap()
      await drawer.getByRole('button', { name: /Leo Hartmann/ }).tap()
      const sheet = dialog(page, 'Steckbrief')
      await expect(sheet.getByRole('heading', { name: 'Leo Hartmann' })).toBeVisible()
      await expect(sheet).toContainText('Fokus · Ida Hartmann')
      expect(Math.round((await sheet.boundingBox())!.height)).toBe(Math.round(size.height * 0.44))
      if (screenshots) await page.screenshot({ path: resolve(screenshots, `${size.width}-sheet.png`) })
      await sheet.getByRole('button', { name: 'Inspektor vergrößern' }).click()
      expect((await sheet.boundingBox())!.height).toBeGreaterThan(size.height * 0.9)
      const editorButton = sheet.getByRole('button', { name: 'Bearbeiten', exact: true })
      await editorButton.tap()
      const editor = dialog(page, 'Person bearbeiten')
      await expect(editor.getByLabel('Vorname')).toBeFocused()
      const apply = editor.getByRole('button', { name: 'Übernehmen', exact: true })
      await expect(apply).toBeInViewport({ ratio: 1 })
      if (screenshots) await page.screenshot({ path: resolve(screenshots, `${size.width}-formular.png`) })
      if (size.width === 390) {
        await page.setViewportSize({ width: 390, height: 510 })
        await expect(apply).toBeInViewport({ ratio: 1 })
        if (screenshots) await page.screenshot({ path: resolve(screenshots, '390-formular-reduziert.png') })
      }
      await page.keyboard.press('Escape')
      await expect(editorButton).toBeFocused()
      await editorButton.click()
      await editor.getByLabel('Geburtsort').fill('Bremen')
      await expect(apply).toBeInViewport({ ratio: 1 })
      await apply.click()
      await expect(sheet).toContainText('Bremen')
      await expect(sheet).toContainText('Fokus · Ida Hartmann')
      await sheet.getByRole('button', { name: '+ Kind' }).tap()
      const relation = dialog(page, 'Kind hinzufügen')
      await relation.getByLabel('Neu anlegen').check()
      await relation.getByLabel('Vorname').fill('Mika')
      await expect(relation.getByLabel('Vorname')).toBeFocused()
      const link = relation.getByRole('button', { name: 'Übernehmen', exact: true })
      await expect(link).toBeInViewport({ ratio: 1 })
      if (screenshots) await page.screenshot({
        path: resolve(screenshots, size.width === 390 ? '390-beziehung-reduziert.png' : '768-beziehung.png'),
      })
      await link.tap()
      await expect(sheet).toContainText('Mika')
      await page.setViewportSize({ width: 320, height: size.height })
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    } finally { await context.close() }
  })
}

const tree = (page: Page) => page.getByRole('region', { name: 'Gesamtbaum' })
const graphSvg = (page: Page) => page.locator('.graph-stage')
const graphWorld = (page: Page) => graphSvg(page).locator(':scope > g')
const viewButton = (page: Page, name: string) => page.getByRole('navigation', { name: 'Ansichten' }).getByRole('button', { name, exact: true })
const graphPerson = (page: Page, id: string) => graphSvg(page).locator(`.graph-card[data-person-id="${id}"]`)
const foldButton = (page: Page, id: string) => graphSvg(page).locator(`[data-node-id="${id}"] .fold-button`)

async function importPhase3(page: Page) {
  await page.goto('./')
  await openTransfer(page)
  const transfer = dialog(page, 'Import / Export')
  await transfer.getByLabel('JSON-Datei prüfen').setInputFiles(jsonFile(phase3Family()))
  await transfer.getByRole('button', { name: 'Backup übernehmen' }).click()
  await expect(saveStatus(page)).toHaveText('Gespeichert')
  await expect(tree(page).locator('.graph-card')).toHaveCount(14)
}

async function referenceFrame(page: Page, name: string) {
  if (!phase3Screenshots) return
  await page.evaluate(() => document.fonts.ready.then(() => true))
  await page.screenshot({ path: resolve(phase3Screenshots, name), animations: 'disabled' })
}

test('Phase 3 · gemeinsame Auswahl, Belegpfad, Sanduhr, Zeitstrahl und drei Referenzbilder', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const failures: string[] = []
  page.on('pageerror', error => failures.push(error.message))
  await importPhase3(page)
  await select(page, 'Ruth Hartmann')
  const proof = inspector(page).getByRole('region', { name: 'Verwandtschaft zum Fokus' })
  await expect(proof.getByText('Großtante mütterlicherseits', { exact: true })).toBeVisible()
  await expect(proof.getByRole('list', { name: 'Belegter Weg' })).toContainText('Marta Hartmann')
  await referenceFrame(page, 'phase-3-gesamtbaum.png')
  const before = await exportDocument(page)
  const fitted = await graphWorld(page).getAttribute('transform')
  await page.getByRole('button', { name: 'Vergrößern' }).click()
  await expect(graphWorld(page)).not.toHaveAttribute('transform', fitted!)
  const camera = await graphWorld(page).getAttribute('transform')
  await viewButton(page, 'Fokus-Ansicht').press('Enter')
  const focus = page.getByRole('region', { name: 'Fokus-Ansicht' })
  await expect(inspector(page).getByRole('heading', { name: 'Ruth Hartmann' })).toBeVisible()
  await expect(focus.locator('.focus-card[data-person-id="p_nora"]')).toContainText('Mutter von Ida Hartmann · Pflege')
  await expect(focus.getByText('Mutter von Ida Hartmann · Pflege')).toBeVisible()
  const partner = focus.locator('.focus-card[data-person-id="p_robin"]')
  await expect(partner).toContainText('Ehe · Geschieden · 2018 – ca. 2020')
  await expect(partner).toContainText('Ehe · Aktuell · ab 2022')
  await expect(inspector(page)).toContainText('Fokus · Ida Hartmann')
  await focus.locator('.focus-card[data-person-id="p_marta"]').click()
  await expect(inspector(page).getByRole('heading', { name: 'Marta Hartmann' })).toBeVisible()
  await referenceFrame(page, 'phase-3-fokus-ansicht.png')
  await viewButton(page, 'Gesamtbaum').click()
  await expect(graphWorld(page)).toHaveAttribute('transform', camera!)
  await viewButton(page, 'Zeitstrahl').click()
  const timeline = page.getByRole('region', { name: 'Zeitstrahl' })
  const row = (id: string) => timeline.locator(`[data-person-id="${id}"]`)
  await expect(row('p_elise')).toContainText('Sterbejahr unbekannt')
  await expect(row('p_elise').locator('.timeline-bar')).toHaveAttribute('data-open', 'true')
  await expect(row('p_nora')).toContainText('Geburtsjahr unbekannt · † 2014')
  await expect(row('p_nora').locator('.timeline-death')).toBeVisible()
  await expect(row('p_grete')).toContainText('ca. 1950')
  await row('p_grete').press('Enter')
  await expect(inspector(page).getByRole('heading', { name: 'Grete Hartmann' })).toBeVisible()
  await referenceFrame(page, 'phase-3-zeitstrahl.png')
  await timeline.getByLabel('Zeitstrahl sortieren').selectOption('generation')
  await inspector(page).getByRole('button', { name: 'Im Gesamtbaum zeigen' }).click()
  await expect(graphPerson(page, 'p_grete')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => {
    const stage = (await graphSvg(page).boundingBox())!, person = (await graphPerson(page, 'p_grete').boundingBox())!
    return Math.abs(stage.x + stage.width / 2 - person.x - person.width / 2)
  }).toBeLessThan(2)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  expect(await exportDocument(page)).toEqual(before)
  expect(failures).toEqual([])
})

test('Phase 3 · Plusgriffe und Einzelrolle am gemeinsamen Elternstamm', async ({ page }) => {
  await page.goto('./')
  await expect(tree(page).locator('.relation-grip')).toHaveCount(3)
  await tree(page).getByRole('button', { name: 'Elternteil hinzufügen', exact: true }).press('Enter')
  await expect(dialog(page, 'Elternteil hinzufügen')).toBeVisible()
  await page.keyboard.press('Escape')
  await tree(page).getByRole('button', { name: 'Partner:in hinzufügen', exact: true }).press('Enter')
  await expect(dialog(page, 'Partner:in hinzufügen')).toBeVisible()
  await page.keyboard.press('Escape')
  await tree(page).getByRole('button', { name: 'Kind hinzufügen', exact: true }).click()
  const addChild = dialog(page, 'Kind hinzufügen')
  await addChild.getByRole('combobox', { name: 'Vorhandene Person', exact: true }).selectOption('p_ben')
  await addChild.getByLabel('Elternschaft').selectOption('foster')
  await addChild.getByLabel('Rolle').selectOption('mother')
  await addChild.getByRole('button', { name: 'Übernehmen' }).click()
  await expect(saveStatus(page)).toHaveText('Gespeichert')
  await expect(inspector(page)).toContainText('Pflege · Mutter')

  const edge = tree(page).getByRole('button', { name: 'Biologisch · Paul Berger', exact: true })
  await expect(edge).toHaveCount(1)
  const point = await edge.locator('.edge-hit').evaluate((line: SVGPolylineElement) => {
    const point = line.getPointAtLength(line.getTotalLength() / 2).matrixTransform(line.getScreenCTM()!)
    return { x: point.x, y: point.y }
  })
  await page.mouse.click(point.x, point.y)
  await expect(inspector(page).getByRole('heading', { name: 'Kind und Elternrolle wählen' })).toBeVisible()
  await inspector(page).getByRole('button', { name: 'Elternrolle Paul Berger für Leo Hartmann bearbeiten' }).click()
  const editRole = dialog(page, 'Elternrolle bearbeiten')
  await editRole.getByLabel('Elternschaft').selectOption('adoptive')
  await editRole.getByRole('button', { name: 'Übernehmen' }).click()
  await select(page, 'Leo Hartmann')
  await expect(inspector(page)).toContainText('Vater · Adoptiv')
  await select(page, 'Ida Hartmann')
  await expect(inspector(page)).toContainText('Vater · Biologisch')
})

test('Phase 3 · Falten erhält einen offenen Zweitpfad und Aufdecken öffnet einen Wurzelpfad', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await importPhase3(page)
  await foldButton(page, 'u_ida').press('Enter')
  await expect(foldButton(page, 'u_ida')).toHaveAttribute('aria-expanded', 'false')
  await expect(graphPerson(page, 'p_lia')).toBeVisible()
  await foldButton(page, 'u_lia_pflege').press('Enter')
  await expect(graphPerson(page, 'p_lia')).toHaveCount(0)
  await select(page, 'Lia Hartmann')
  await expect(inspector(page).getByText('Adoptivtochter', { exact: true }).first()).toBeVisible()
  await inspector(page).getByRole('button', { name: 'Im Gesamtbaum zeigen' }).click()
  await expect(graphPerson(page, 'p_lia')).toBeVisible()
  await expect(graphPerson(page, 'p_lia')).toHaveAttribute('aria-pressed', 'true')
  await foldButton(page, 'u_lia_pflege').press('Enter')
  await expect(graphPerson(page, 'p_lia')).toHaveCount(0)
  await inspector(page).getByRole('button', { name: 'Fokussieren' }).click()
  await expect(graphPerson(page, 'p_lia')).toBeVisible()
  await expect(foldButton(page, 'u_lia_pflege')).toHaveAttribute('aria-expanded', 'true')
  await select(page, 'Ida Hartmann')
  await expect(inspector(page).getByText('Adoptivmutter', { exact: true }).first()).toBeVisible()
})

test('Phase 3 · Filter, Minikarte, Drag und Tastatur verschieben genau einmal pro Umordnung', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('./')
  await expect(graphPerson(page, 'p_leo')).toBeVisible()
  const jobs = async () => Number(await graphSvg(page).getAttribute('data-layout-jobs'))
  const initialJobs = await jobs()
  const atStart = await graphWorld(page).getAttribute('transform')
  const mini = page.getByLabel('Minikarte')
  const map = (await mini.boundingBox())!
  await page.mouse.move(map.x + 25, map.y + 23)
  await page.mouse.down()
  await page.mouse.move(map.x + 75, map.y + 36, { steps: 3 })
  await page.mouse.up()
  await expect(graphWorld(page)).not.toHaveAttribute('transform', atStart!)
  await mini.press('ArrowRight')
  const camera = await graphWorld(page).getAttribute('transform')
  await graphSvg(page).press('ArrowDown')
  await expect(graphWorld(page)).not.toHaveAttribute('transform', camera!)
  const stage = (await graphSvg(page).boundingBox())!
  const beforePan = await graphWorld(page).getAttribute('transform')
  await page.mouse.move(stage.x + 8, stage.y + 93)
  await page.mouse.down()
  await page.mouse.move(stage.x + 59, stage.y + 114, { steps: 4 })
  await page.mouse.up()
  await expect(graphWorld(page)).not.toHaveAttribute('transform', beforePan!)
  const beforeWheel = await page.getByLabel('Zoomstufe').textContent()
  await page.mouse.wheel(0, -100)
  await expect(page.getByLabel('Zoomstufe')).not.toHaveText(beforeWheel!)
  expect(await jobs()).toBe(initialJobs)
  await page.getByRole('button', { name: 'Alles zeigen', exact: true }).click()

  const filter = tree(page).getByRole('button', { name: 'Adoption', exact: true })
  await filter.click()
  await expect(filter).toHaveAttribute('aria-pressed', 'true')
  await expect(tree(page).locator('.edge-biological[data-dimmed="true"]').first()).toHaveCSS('opacity', '0.25')
  await filter.click()
  await expect(tree(page).locator('.edge[data-dimmed="true"]')).toHaveCount(0)
  await select(page, 'Ben Wolff')
  await expect(tree(page).locator('.edge[data-step="true"]')).toHaveCount(6)
  await select(page, 'Ida Hartmann')
  const ida = graphPerson(page, 'p_ida')
  const leo = graphPerson(page, 'p_leo')
  const x = async (id: typeof ida) => (await id.boundingBox())!.x
  const idaStartsLeft = (await x(ida)) < (await x(leo))
  await ida.press(idaStartsLeft ? 'ArrowRight' : 'ArrowLeft')
  await expect.poll(async () => (await x(ida)) < (await x(leo))).toBe(!idaStartsLeft)
  expect(await jobs()).toBe(initialJobs + 1)
  const a = (await ida.boundingBox())!, b = (await leo.boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width * (idaStartsLeft ? .25 : .75), b.y + b.height / 2, { steps: 8 })
  await expect(graphSvg(page).locator('.card-drop')).toHaveCount(1)
  await page.mouse.up()
  await expect.poll(async () => (await x(ida)) < (await x(leo))).toBe(idaStartsLeft)
  expect(await jobs()).toBe(initialJobs + 2)
  await page.getByRole('button', { name: 'Anordnen', exact: true }).click()
  await expect.poll(jobs).toBe(initialJobs + 3)
})

test('Phase 3 · Zwei-Pointer-Pinch und umschließende Ansichten bei 390 px', async ({ browser, siteUrl }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    reducedMotion: 'reduce' })
  try {
    const page = await context.newPage()
    await page.goto(siteUrl)
    await expect(graphPerson(page, 'p_ida')).toBeVisible()
    await expect(page.getByLabel('Minikarte')).toHaveCount(0)
    await expect(tree(page).locator('.graph-legend')).not.toHaveAttribute('open', '')
    const stage = (await graphSvg(page).boundingBox())!
    const jobs = await graphSvg(page).getAttribute('data-layout-jobs')
    const zoom = Number((await page.getByLabel('Zoomstufe').textContent())?.split(' ')[0])
    const cdp = await context.newCDPSession(page)
    const y = Math.round(stage.y + 58)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 0, x: 70, y }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 0, x: 70, y }, { id: 1, x: 150, y }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 0, x: 45, y: y + 12 }, { id: 1, x: 200, y: y + 12 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(async () => Number((await page.getByLabel('Zoomstufe').textContent())?.split(' ')[0])).toBeGreaterThan(zoom)
    await expect(graphSvg(page)).toHaveAttribute('data-layout-jobs', jobs!)
    for (const name of ['Fokus-Ansicht', 'Zeitstrahl']) {
      await viewButton(page, name).tap()
      await expect(page.getByRole('region', { name })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    }
  } finally { await context.close() }
})
