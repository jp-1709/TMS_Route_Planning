import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})
const map = (page: Page) => page.getByRole('region', { name: /^Map of the trips/ })
const plan = '/planning/PLAN-DEMO'

for (const [width, height] of [[390, 780], [800, 650], [1200, 700], [1440, 860], [1920, 1080]] as const)
  test(`the map is in view at ${width} pixels and nothing covers anything`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    for (const open of ['/', '/trips', plan]) {
      if (open === plan) {
        await page.goto('/planning')
        await page.getByRole('link', { name: 'ILSKFC23122026' }).click()
        if (width < 768) await page.getByRole('button', { name: 'Map', exact: true }).click()
      } else await page.goto(open)
      await expect(map(page).locator('canvas')).toBeVisible()
      await expect(page.locator('.map-pin').first()).toBeVisible({ timeout: 15_000 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
      if (width < 768) continue
      const box = (await map(page).boundingBox())!
      expect([Math.round(box.width), Math.round(box.height)]).toEqual([width, height])
      const overlaps = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll('.map-panel, header, nav, main section, main dl')].filter((e) => !e.parentElement!.closest('.map-panel, section, header') && e.checkVisibility()).map((e) => [e, e.getBoundingClientRect()] as const).filter(([, r]) => r.width > 0)
        const name = (e: Element) => e.getAttribute('aria-label') ?? e.textContent!.slice(0, 30)
        return boxes.flatMap(([a, x], i) => boxes.slice(i + 1).flatMap(([b, y]) => (x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1 ? [`${name(a)} | ${name(b)}`] : [])))
      })
      expect(overlaps, open).toEqual([])
    }
  })

test('today: trucks on the road, deliveries by state and by trip', async ({ page }) => {
  await page.goto('/trips')
  await expect(page.locator('.map-truck')).toHaveCount(3)
  await expect(page.getByText('3 trucks on the road')).toBeVisible()
  const list = page.getByRole('region', { name: 'Deliveries of the day' })
  await page.getByRole('button', { name: /^To deliver/ }).click()
  await expect(list.locator('li')).toHaveCount(1)
  await page.getByRole('button', { name: /^All/ }).click()
  await page.getByLabel('Search outlet, trip or driver').fill('muttrah')
  await expect(list.locator('li')).toHaveCount(1)
  await page.getByLabel('Search outlet, trip or driver').fill('')
  await page.getByRole('button', { name: 'Show T001300 on the map' }).click()
  await expect(list.locator('li')).toHaveCount(5)
  // The truck keeps moving.
  const at = () => page.locator('.map-truck', { hasText: '6880AK' }).evaluate((e) => e.style.transform)
  await page.waitForTimeout(1500)
  const before = await at()
  await expect.poll(at, { timeout: 20_000 }).not.toBe(before)
})

for (const theme of ['dark', 'light'] as const)
  test(`accessibility, ${theme}`, async ({ page }) => {
    await page.addInitScript((v) => localStorage.setItem('ils-tms.prefs', JSON.stringify({ theme: v })), theme)
    for (const open of ['/', '/trips']) {
      await page.goto(open)
      await expect(page.locator('.map-pin').first()).toBeVisible({ timeout: 15_000 })
      expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([])
    }
  })

test('short window: a job dragged from the unassigned list lands on the truck', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 610 })
  await page.goto('/planning')
  await page.getByRole('link', { name: 'ILSKFC23122026' }).click()
  const job = page.getByRole('region', { name: 'Unassigned jobs' }).getByRole('button', { name: /KFC Sur/, expanded: false })
  const a = (await job.boundingBox())!
  await page.mouse.move(a.x + 90, a.y + 12)
  await page.mouse.down()
  await page.mouse.move(a.x + 75, a.y + 18, { steps: 4 })
  // The cards show what each truck would carry, so they have grown by now.
  await expect(page.getByText('Volume if dropped').first()).toBeVisible()
  const b = (await page.locator('#trip-2131DS').boundingBox())!
  await page.mouse.move(b.x + 130, b.y + 30, { steps: 8 })
  await expect(page.getByText('Dropping here overloads this truck.')).toBeVisible()
  // Holding still near an edge must not scroll the list under the dragged row.
  await page.waitForTimeout(700)
  await page.mouse.up()
  await expect(page.getByRole('heading', { name: 'Unassigned (4)' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Finalize', exact: true })).toBeDisabled()
})
