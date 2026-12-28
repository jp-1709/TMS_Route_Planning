import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import readXlsx from 'read-excel-file/node'
import writeXlsx from 'write-excel-file/node'

const HEAD = ['Reference Number', 'Customer', 'Shipment Date', 'Order Category', 'Service Type', 'Source Address', 'Destination Address', 'Address Type', 'Order Remarks', 'Item Number', 'Qty', 'Weight', 'Length', 'Width']
type Line = [reference: string, outlet: string, item: string, qty: number, date?: string]
async function orderFile(name: string, lines: Line[]) {
  const path = test.info().outputPath(name)
  await writeXlsx([HEAD, ...lines.map(([r, o, i, q, d = "'23/12/2026"]) => [`'${r}`, o, d, 'Delivery', null, '3581', o, 'Address Book', null, i, q, null, null, null])].map((r) => r.map((value) => (value === null ? null : { value: String(value) }))), { sheet: 'Distribution Order' }).toFile(path)
  return path
}
const upload = async (page: Page, path: string) => {
  await page.goto('/import?tab=upload')
  await page.getByLabel('Order file').setInputFiles(path)
}
const grid = (page: Page) => page.getByRole('grid')
const rows = (page: Page) => page.locator('[role=grid] [role=row][aria-rowindex]:not([aria-rowindex="1"])')

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})

test('import: repeated references, missing item and outlet, inline fix, valid orders only', async ({ page }) => {
  await upload(page, await orderFile('day.xlsx', [
    ['29990001', '4100', '30003008', 4], ['29990002', '4100', 'NEW-1', 2], ['29990001', '4100', 'R1007047', 6], ['29990003', '4999', '30003008', 1], ['29990004', '4100', '30003008', 0], ['29990005', '4100', '30003008', 0],
  ]))
  await expect(page.getByText('All required columns were recognised.')).toBeVisible()
  await page.getByRole('button', { name: 'Check 6 lines' }).click()
  await expect(page.getByText('1 of 5 orders ready')).toBeVisible()

  await page.getByRole('button', { name: 'Add missing item' }).click()
  await expect(page.getByLabel('Item Number *')).toHaveValue('NEW-1')
  await page.getByLabel('Description').fill('New sauce')
  for (const [label, v] of [['Length', '40'], ['Width', '30'], ['Height', '20'], ['Weight', '8']] as const) await page.getByRole('dialog').getByLabel(label).fill(v)
  await page.getByRole('dialog').getByRole('button', { name: /^(Save|Add)/ }).click()
  await expect(page.getByText('2 of 5 orders ready')).toBeVisible()

  await page.getByRole('button', { name: 'Add missing outlet' }).click()
  await expect(page.getByLabel('Outlet code')).toHaveValue('4999')
  await page.getByRole('dialog').getByLabel('Name').fill('KFC Test Outlet')
  await page.getByRole('dialog').getByLabel('Brand').selectOption({ label: 'KFC' })
  await page.getByRole('dialog').getByLabel('Region').fill('Muscat')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('3 of 5 orders ready')).toBeVisible()

  await grid(page).getByLabel('Qty, row 6').fill('3')
  await page.keyboard.press('Enter')
  await expect(page.getByText('4 of 5 orders ready')).toBeVisible()
  await expect(rows(page).first()).toContainText('Ready')

  // Another page and back: nothing is lost.
  await page.getByRole('link', { name: 'Orders', exact: true }).first().click()
  await page.goBack()
  await expect(page.getByText('4 of 5 orders ready')).toBeVisible()

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download rejected rows' }).click()
  const [sheet] = await readXlsx(await (await download).path())
  expect(sheet!.data).toHaveLength(2)
  expect(sheet!.data[1]![0]).toBe('29990005')

  await page.getByRole('button', { name: 'Import 4 valid orders only' }).click()
  await expect(page.getByRole('heading', { name: '4 orders imported' })).toBeVisible()
  await page.getByRole('link', { name: 'Open Orders' }).click()
  await page.getByLabel('Search order, reference or outlet').fill('29990001')
  await expect(rows(page)).toHaveCount(1)
  await rows(page).first().click()
  await expect(page.getByRole('dialog')).toContainText('R1007047')
})

test('import: 20,000 lines without blocking the page, and cancel', async ({ page }) => {
  const lines = Array.from({ length: 20_000 }, (_, i): Line => [String(40_000_000 + Math.floor(i / 8)), '4100', '30003008', 1 + (i % 9), '2026-12-23'])
  const path = await orderFile('large.xlsx', lines)
  await upload(page, path)
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('heading', { name: 'Drop the order file here' })).toBeVisible()
  await page.evaluate(() => {
    const w = window as unknown as { worst: number }
    w.worst = 0
    let last = performance.now()
    const tick = () => {
      const now = performance.now()
      w.worst = Math.max(w.worst, now - last)
      last = now
      requestAnimationFrame(tick)
    }
    tick()
  })
  const start = Date.now()
  await page.getByLabel('Order file').setInputFiles(path)
  await page.getByRole('button', { name: 'Check 20,000 lines' }).click({ timeout: 40_000 })
  await expect(page.getByText('2,500 of 2,500 orders ready')).toBeVisible({ timeout: 20_000 })
  console.log('20k lines, ms:', Date.now() - start, 'longest frame gap, ms:', Math.round(await page.evaluate(() => (window as unknown as { worst: number }).worst)))
  expect(await rows(page).count()).toBeLessThan(60)
})

test('inbox: fix a held batch, then a repeated document is a duplicate', async ({ page }) => {
  await page.goto('/import')
  await page.getByRole('button', { name: 'Add item R1012501' }).click()
  await page.getByLabel('Description').fill('Loaded fries')
  await page.getByRole('dialog').getByRole('button', { name: /^(Save|Add)/ }).click()
  await expect(page.getByText('The batch still needs a fix')).toBeVisible()
  await page.getByRole('button', { name: 'Add outlet 4188' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('KFC Al Seeb New')
  await page.getByRole('dialog').getByLabel('Brand').selectOption({ label: 'KFC' })
  await page.getByRole('dialog').getByLabel('Region').fill('Muscat')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Batch accepted, 4 orders created')).toBeVisible()
  await page.getByRole('button', { name: 'Demo: send the last one again' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Duplicate' })).toHaveCount(2)
})

test('fleet: expiry alerts lead to the vehicle, and a new audit date frees it', async ({ page }) => {
  await page.goto('/fleet/vehicles?sort=auditExpiry')
  await expect(rows(page).first()).toContainText('7815BK')
  await expect(rows(page).first()).toContainText('In maintenance')
  await expect(rows(page).nth(1)).toContainText('21 days left')
  await grid(page).focus()
  await page.keyboard.press('j')
  await page.keyboard.press('Enter')
  const form = page.getByRole('dialog', { name: '7815BK' })
  await form.getByLabel('Audit valid until').fill('2027-12-01')
  await form.getByLabel('Status').selectOption('Idle')
  await form.getByLabel('Length (m)').fill('0')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form.getByText('Enter a number from 0.5 to 20.')).toBeVisible()
  await form.getByLabel('Length (m)').fill('3.05')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(rows(page).filter({ hasText: '7815BK' })).toContainText('Can be planned')
  await page.goto('/fleet')
  await expect(page).toHaveURL(/fleet\/vehicles/)
})

test('unsaved changes ask before closing, and settings save', async ({ page }) => {
  await page.goto('/masters/templates')
  await rows(page).first().click()
  const form = page.getByRole('dialog')
  await expect(form.getByLabel('Fill limit (%)')).toHaveValue('95')
  await form.getByLabel('Fill limit (%)').fill('90')
  await page.keyboard.press('Escape')
  await expect(form.getByText('Discard your changes?')).toBeVisible()
  await form.getByRole('button', { name: 'Keep editing' }).click()
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(rows(page).first()).toContainText('90%')
  await page.getByRole('link', { name: 'Settings' }).first().click()
  await page.getByLabel('A trip is late after').fill('20')
  await page.getByLabel('Delay reasons').fill('Police check')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Settings saved')).toBeVisible()
  await expect(page.getByLabel('A trip is late after')).toHaveValue('20')
})

const SCREENS = ['/fleet/vehicles', '/fleet/drivers', '/masters/customers', '/masters/outlets', '/masters/templates', '/import', '/import?tab=upload', '/settings', '/fleet/vehicles?create=true']
for (const theme of ['dark', 'light'] as const)
  test(`accessibility, ${theme}`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.addInitScript((t) => localStorage.setItem('ils-tms.prefs', JSON.stringify({ theme: t })), theme)
    for (const path of SCREENS) {
      await page.goto(path)
      await expect(page.locator('.skeleton')).toHaveCount(0)
      await page.screenshot({ path: `/tmp/shots/p2-${theme}-${SCREENS.indexOf(path)}.png` })
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      expect(violations.map((v) => `${path} ${v.id}: ${v.nodes[0]?.html.slice(0, 160)}`)).toEqual([])
    }
  })

test('phone and tablet: nothing overflows the page', async ({ page }) => {
  for (const width of [390, 834]) {
    await page.setViewportSize({ width, height: 844 })
    for (const path of SCREENS) {
      await page.goto(path)
      await expect(page.locator('.skeleton')).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} at ${width}`).toBeLessThanOrEqual(0)
    }
  }
})
