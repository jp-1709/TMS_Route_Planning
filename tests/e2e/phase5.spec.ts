import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readSheet } from 'read-excel-file/node'

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})
const figure = (page: Page, label: string) => page.getByLabel('Key figures of the day').locator('div', { hasText: label }).locator('dd')

test('control tower: figures of tomorrow, every topic leads to its fix', async ({ page }) => {
  await page.goto('/')
  await expect(figure(page, 'Orders planned')).toHaveText('119')
  await expect(figure(page, 'Stops')).toHaveText('33')
  await expect(page.getByLabel('Trips of the day').getByRole('article')).toHaveCount(4)
  await expect(page.getByRole('navigation', { name: 'Orders of the day by step' }).getByRole('link')).toHaveCount(6)
  const topics = page.getByRole('region', { name: 'Topics on all dates' })
  await topics.getByRole('link', { name: /is not finalized/ }).click()
  await expect(page.getByRole('heading', { name: /ILSKFC23122026/ })).toBeVisible()
  await page.goBack()
  await topics.getByRole('link', { name: /items have no size/ }).click()
  await expect(page.getByRole('heading', { name: 'Item Master' })).toBeVisible()
  await page.goBack()

  // Another day, in the link so that it can be shared.
  await page.getByRole('button', { name: 'Today, live' }).click()
  await expect(page).toHaveURL(/date=2026-12-22/)
  await expect(page.getByText(/stops done/).first()).toBeVisible()
  await page.getByLabel('Movement date').fill('2027-02-01')
  await expect(page.getByText('No trips on 01 Feb 2027')).toBeVisible()
  await page.getByRole('button', { name: 'Tomorrow', exact: true }).click()
  await page.getByRole('link', { name: /Orders received/ }).click()
  await expect(page).toHaveURL(/\/orders\?.*from=/)
})

test('trip list: filter, sort, own column set, saved view and Excel with real values', async ({ page }) => {
  test.setTimeout(40_000)
  await page.goto('/reports')
  const status = page.getByRole('status').filter({ hasText: /trips/ })
  await expect(status).toContainText('66 trips, 3 still open')
  await page.getByRole('group', { name: 'Filters' }).getByRole('button', { name: 'Vehicle' }).click()
  await page.getByRole('checkbox', { name: /4620YM/ }).check()
  await page.keyboard.press('Escape')
  await expect(status).not.toContainText('66')
  await page.getByRole('button', { name: 'Clear all' }).click()
  await page.getByRole('button', { name: /^Variance/ }).click()

  await page.getByRole('button', { name: 'Report columns' }).click()
  const dialog = page.getByRole('dialog')
  for (const name of ['Total quantity', 'Driver employee ID']) await dialog.getByRole('checkbox', { name }).click()
  await dialog.getByRole('checkbox', { name: 'Override reason' }).check()
  await dialog.getByRole('button', { name: 'Move Movement date up' }).click()
  await dialog.getByRole('button', { name: 'Apply' }).click()
  await page.getByRole('button', { name: 'Views' }).click()
  await page.getByLabel('Name of the view').fill('Customer format')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Customer format', exact: true }).waitFor()
  await page.keyboard.press('Escape')

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Excel' }).click()])
  const [head, first] = await readSheet((await download.path())!)
  expect(head!.slice(0, 2)).toEqual(['Movement date', 'Trip ID'])
  expect(head).toHaveLength(26)
  expect(head).not.toContain('Total quantity')
  const at = (name: string) => first![head!.indexOf(name)]
  expect(at('Movement date')).toBeInstanceOf(Date)
  expect(at('Estimated start')).toBeInstanceOf(Date)
  expect(typeof at('Weight utilization %')).toBe('number')

  await page.getByRole('button', { name: 'Print or PDF' }).click()
  await expect(dialog.getByText('Trip list, 66 trips')).toBeVisible()
})

test('kpi pack: figures, reasons, overload with its reason, wrong period', async ({ page }) => {
  await page.goto('/reports?tab=kpi')
  await expect(page.getByLabel('Key figures', { exact: true })).toContainText('Deliveries completed')
  await expect(page.locator('.recharts-surface').first()).toBeVisible()
  await expect(page.getByRole('region', { name: 'Trips above 100%', exact: true })).toContainText('Weekend promotion stock')
  await expect(page.getByRole('region', { name: 'Delay reasons' }).getByRole('row').last()).toContainText('100%')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Excel' }).click()])
  expect(download.suggestedFilename()).toBe('kpi-pack_2026-12-01_2026-12-22.xlsx')
  await page.getByLabel('First day').fill('2026-12-30')
  await expect(page.getByRole('alert')).toHaveText('The first day is after the last day.')
  await page.getByLabel('Period').selectOption({ label: 'Last month' })
  await expect(page.getByText('No trips in this period')).toBeVisible()
})

for (const theme of ['dark', 'light'] as const)
  test(`accessibility, ${theme}`, async ({ page }) => {
    test.setTimeout(60_000)
    await page.addInitScript((v) => localStorage.setItem('ils-tms.prefs', JSON.stringify({ theme: v })), theme)
    const check = async () => expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze()).violations.map((v) => [v.id, v.nodes[0]?.html])).toEqual([])
    await page.goto('/')
    await page.getByLabel('Trips of the day').getByRole('article').first().waitFor()
    await page.locator('.map-depot').waitFor({ state: 'attached' })
    await check()
    await page.goto('/reports')
    await page.getByRole('row').nth(3).waitFor()
    await check()
    await page.getByRole('button', { name: 'Report columns' }).click()
    await page.getByRole('dialog').waitFor()
    await page.waitForTimeout(250)
    await check()
    await page.goto('/reports?tab=kpi')
    await page.locator('.recharts-surface').nth(2).waitFor()
    await page.waitForTimeout(300)
    await check()
  })

for (const [name, width, height] of [['phone', 390, 780], ['tablet', 820, 1100]] as const)
  test(`fits a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    for (const path of ['/', '/reports', '/reports?tab=kpi']) {
      await page.goto(path)
      await page.getByText(/T00|Deliveries completed/).first().waitFor()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0)
    }
  })

test('first load stays under 250 KB, without the demo data', async ({ page }) => {
  const { gzipSync } = await import('node:zlib')
  let bytes = 0
  page.on('response', async (r) => {
    // Map and charts come later. The mock server and what only it needs are not part of a real installation.
    if (/\.js$/.test(r.url()) && !/mockTransport|route-map|maplibre|comlink/.test(r.url())) bytes += gzipSync(await r.body()).length
  })
  await page.goto('/')
  await page.getByRole('article').first().waitFor()
  expect(bytes).toBeGreaterThan(100_000)
  expect(bytes).toBeLessThan(250_000)
})
