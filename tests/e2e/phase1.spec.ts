import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import readXlsx from 'read-excel-file/node'
import writeXlsx from 'write-excel-file/node'

const rows = (page: Page) => page.locator('[role=grid] [role=row][aria-rowindex]:not([aria-rowindex="1"])')
const open = async (page: Page, path: string) => {
  await page.goto(path)
  await expect(rows(page).first()).toBeVisible()
}
const demo = async (page: Page, item: string) => {
  await page.getByRole('button', { name: /account of/ }).click()
  await page.getByRole('menuitemcheckbox', { name: item }).click()
  await page.keyboard.press('Escape')
}

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})

test('orders by keyboard: move, open, browse, select, change date', async ({ page }) => {
  await open(page, '/orders')
  await page.keyboard.press('j')
  await page.keyboard.press('j')
  const second = (await rows(page).nth(1).getAttribute('id'))!.slice(4)
  await page.getByRole('grid').focus()
  await page.keyboard.press('Enter')
  const drawer = page.getByRole('dialog', { name: second })
  await expect(drawer.getByText('Plan and trip')).toBeVisible()
  await page.keyboard.press('j')
  const third = (await rows(page).nth(2).getAttribute('id'))!.slice(4)
  await expect(page.getByRole('dialog', { name: third })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('x')
  await page.keyboard.press('k')
  await page.keyboard.press('x')
  await expect(page.getByText('2 orders selected')).toBeVisible()
  await page.keyboard.press('m')
  await page.getByLabel('New shipment date').fill('2026-12-29')
  await page.keyboard.press('Enter')
  await expect(page.getByText('2 orders moved to 29 Dec 2026')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('filters live in the URL and survive a reload', async ({ page }) => {
  await open(page, '/orders')
  await page.getByRole('tab', { name: /^All/ }).click()
  await page.keyboard.press('/')
  await page.keyboard.type('Ruwi')
  await expect(page).toHaveURL(/tab=all.*q=Ruwi|q=Ruwi.*tab=all/)
  await page.getByRole('button', { name: 'Brand' }).click()
  await page.getByRole('checkbox', { name: 'Pizza Hut' }).check()
  await expect(page).toHaveURL(/brand=/)
  await page.reload()
  await expect(rows(page).first()).toContainText('Pizza Hut Ruwi')
  await page.getByRole('button', { name: 'Clear all' }).click()
  await expect(page).not.toHaveURL(/q=|brand=/)
  await expect(page.getByLabel('Search order, reference or outlet')).toHaveValue('')
})

test('new order: checks fields, refuses a used reference, then appears in the list', async ({ page }) => {
  await open(page, '/orders')
  const used = (await page.locator('[role=gridcell]').nth(2).textContent())!
  await page.getByRole('button', { name: 'Order', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'New order' })
  await form.getByRole('button', { name: 'Create order' }).click()
  await expect(form.getByText('Add at least one item.')).toBeVisible()
  await form.getByLabel(/^Reference/).fill(used)
  await form.getByLabel(/^Outlet/).selectOption({ label: 'KFC Mabela (Muscat)' })
  await form.getByPlaceholder('Add an item by number or description').fill('30003008')
  await form.getByRole('option', { name: /30003008/ }).click()
  await form.getByLabel('Quantity of 30003008').fill('10')
  await expect(form.getByText('10 units, 0.512 m³, 118.0 kg')).toBeVisible()
  await form.getByRole('button', { name: 'Create order' }).click()
  await expect(form.getByText('already used')).toBeVisible()
  await form.getByLabel(/^Reference/).fill('88800001')
  await form.getByRole('button', { name: 'Create order' }).click()
  await expect(page.getByRole('dialog').getByText('88800001')).toBeVisible()
})

test('split and cancel', async ({ page }) => {
  await open(page, '/orders?from=2026-12-26')
  const id = (await rows(page).first().getAttribute('id'))!.slice(4)
  await page.getByRole('button', { name: `More actions for ${id}` }).click()
  await page.getByRole('menuitem', { name: 'Split' }).click()
  const split = page.getByRole('dialog', { name: `Split order ${id}` })
  await split.getByRole('spinbutton').first().fill('2')
  await split.getByRole('button', { name: 'Split order' }).click()
  await expect(page.getByRole('dialog').getByText(`Split from order ${id}`)).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: `More actions for ${id}` }).click()
  await page.getByRole('menuitem', { name: 'Cancel order' }).click()
  const cancel = page.getByRole('dialog', { name: `Cancel order ${id}` })
  await cancel.getByRole('button', { name: `Cancel order ${id}` }).click()
  await expect(cancel.getByText('Enter a reason.')).toBeVisible()
  await cancel.getByRole('button', { name: 'Duplicate order' }).click()
  await cancel.getByRole('button', { name: `Cancel order ${id}` }).click()
  await expect(page.locator(`#row-${id}`)).toHaveCount(0)
})

test('export has real numbers and dates', async ({ page }) => {
  await open(page, '/orders')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()])
  const sheet = (await readXlsx(await file.path()))[0]!.data
  expect(sheet).toHaveLength(160)
  const at = (h: string) => sheet[0]!.indexOf(h)
  expect(sheet[1]![at('Shipment Date')]).toBeInstanceOf(Date)
  expect(typeof sheet[1]![at('CBM')]).toBe('number')
  expect(typeof sheet[1]![at('Reference No.')]).toBe('string')
})

test('items: inline edit by keyboard, rollback when offline, conflict dialog', async ({ page }) => {
  await open(page, '/masters/items?q=30003008')
  const row = page.locator('#row-30003008')
  await page.keyboard.press('j')
  await page.keyboard.press('e')
  await page.keyboard.type('60')
  await page.keyboard.press('Tab')
  await page.keyboard.type('25')
  await page.keyboard.press('Enter')
  await expect(row).toContainText('0.0525')
  await expect(row.getByRole('button', { name: /edit Width, cm of 30003008/ })).toHaveText('25')

  await demo(page, 'Someone edits first on next save')
  await row.getByRole('button', { name: /edit Weight/ }).click()
  await page.keyboard.type('14')
  await page.keyboard.press('Enter')
  const conflict = page.getByRole('dialog', { name: /30003008 changed while/ })
  await expect(conflict).toContainText('12.3')
  await conflict.getByRole('button', { name: 'Save my change on top' }).click()
  await expect(row.getByRole('button', { name: /edit Weight/ })).toHaveText('14.0')

  await demo(page, 'Server offline')
  await row.getByRole('button', { name: /edit Weight/ }).click()
  await page.keyboard.type('99')
  await page.keyboard.press('Enter')
  await expect(page.getByText(/30003008 was not saved/)).toBeVisible()
  await expect(row.getByRole('button', { name: /edit Weight/ })).toHaveText('14.0')
})

test('items: bulk upload shows problems and saves the rest', async ({ page }) => {
  const path = test.info().outputPath('items.xlsx')
  await writeXlsx([['Item Number', 'Description', 'Length', 'Width', 'Height', 'Weight', 'Cargo Type'], ['NEW-1', 'Test tray', 40, 30, 20, 5, 'Dry'], ['30003008', null, null, null, null, 13, null], ['BAD-1', 'Broken', 'x', 1, 1, 1, 'Dry']]).toFile(path)
  await open(page, '/masters/items')
  await page.getByRole('button', { name: 'Upload' }).click()
  await page.getByLabel('Excel file').setInputFiles(path)
  await expect(page.getByText('1 row has a problem')).toBeVisible()
  await page.getByRole('button', { name: 'Save 2 items' }).click()
  await expect(page.getByText('1 items added, 1 updated')).toBeVisible()
  await page.getByLabel('Search item number or description').fill('NEW-1')
  await expect(page.locator('#row-NEW-1')).toContainText('0.0240')
})

test('command bar finds an order', async ({ page }) => {
  await open(page, '/masters/items')
  await page.keyboard.press('Control+k')
  await expect(page.getByPlaceholder(/^Order, reference/)).toBeFocused()
  await page.keyboard.type('O027640')
  await page.getByRole('option', { name: /O027640/ }).click()
  await expect(page.getByRole('dialog', { name: 'O027640' }).getByText('T001303')).toBeVisible()
})

test('server offline shows the message and recovers', async ({ page }) => {
  await open(page, '/masters/items')
  await demo(page, 'Server offline')
  await page.getByRole('link', { name: 'Orders' }).click()
  await expect(page.getByText('This could not be loaded')).toBeVisible()
  await demo(page, 'Server offline')
  await expect(rows(page).first()).toBeVisible()
})

test('only the visible rows are in the page', async ({ page }) => {
  await open(page, '/orders?tab=all&size=500')
  expect(await rows(page).count()).toBeLessThan(45)
  await page.getByRole('grid').focus()
  await page.keyboard.press('End')
  await expect(page.locator('[aria-rowindex="501"]')).toBeVisible()
})

for (const [name, width] of [['phone', 390], ['tablet', 820]] as const)
  test(`fits a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    for (const path of ['/orders', '/masters/items', '/settings/design-system']) {
      await page.goto(path)
      await page.waitForTimeout(500)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
      const grid = page.getByRole('grid')
      if (await grid.count()) expect(await grid.evaluate((g) => g.scrollWidth - g.clientWidth)).toBeLessThanOrEqual(1)
      await page.screenshot({ path: `/tmp/shots/${name}${path.replaceAll('/', '-')}.png` })
    }
  })

for (const theme of ['dark', 'light'] as const)
  test(`accessibility, ${theme}`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('ils-tms.prefs', JSON.stringify({ theme: t })), theme)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const check = async (shot: string) => {
      await page.waitForTimeout(500)
      await page.screenshot({ path: `/tmp/shots/${theme}-${shot}.png` })
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      expect.soft(violations.map((v) => [v.id, v.nodes.slice(0, 3).map((n) => n.html.slice(0, 160))]), shot).toEqual([])
    }
    await open(page, '/orders?tab=all&open=O027640')
    await expect(page.getByText('Activity')).toBeVisible()
    await check('drawer')
    await open(page, '/orders?create=true')
    await check('form')
    await open(page, '/masters/items?missing=size')
    await check('items')
    await page.goto('/settings/design-system')
    await check('design')
  })
