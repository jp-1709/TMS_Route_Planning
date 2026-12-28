import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'

const DEMO = 'ILSKFC23122026'
const openDemo = async (page: Page, view = 'list') => {
  await page.goto('/planning')
  await page.getByRole('link', { name: DEMO }).click()
  await expect(page.getByRole('heading', { name: 'Unassigned (5)' })).toBeVisible()
  if (view !== 'split') await page.getByRole('button', { name: view[0]!.toUpperCase() + view.slice(1), exact: true }).click()
}
const card = (page: Page, vehicle: string) => page.locator(`#trip-${vehicle}`)
const figure = (page: Page, name: string) => page.getByLabel('Plan figures').locator('div', { has: page.getByText(name, { exact: true }) }).locator('dd')
async function dragTo(page: Page, from: Locator, to: Locator, drop = true) {
  const a = (await from.boundingBox())!
  const b = (await to.boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 4, { steps: 3 })
  await page.mouse.move(b.x + b.width / 2, b.y + 30, { steps: 8 })
  if (drop) await page.mouse.up()
}

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})

test('demo plan: 119 of 124 jobs, five visible with reasons', async ({ page }) => {
  await openDemo(page)
  await expect(figure(page, 'Jobs assigned')).toHaveText('119 of 124')
  await expect(figure(page, 'Stops')).toHaveText('33')
  const list = page.getByRole('region', { name: 'Unassigned jobs' })
  await expect(list.locator('li')).toHaveCount(5)
  for (const why of ['Capacity', 'Permit', 'Temperature', 'No coordinates']) await expect(list.getByText(new RegExp(`^${why}`)).first()).toBeVisible()
  await page.getByLabel('Find an outlet or order').fill('ruwi new')
  await expect(page.getByText(/^On T\d+/)).toBeVisible()
})

test('dragging over capacity warns live, blocks Finalize, and can be undone or overridden', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1300 })
  await openDemo(page)
  const from = card(page, '4620YM').getByRole('button', { name: /^T001303/ })
  await from.click()
  // Take a whole trip's jobs to a smaller truck.
  await from.focus()
  await page.keyboard.press('x')
  const stop = card(page, '4620YM').locator('[data-stop]').first()
  await dragTo(page, stop, card(page, '1956RH'), false)
  await expect(card(page, '1956RH').getByText('Dropping here overloads this truck.')).toBeVisible()
  await expect(card(page, '1956RH').getByText('Volume if dropped')).toBeVisible()
  await page.mouse.up()
  await expect(page.getByRole('button', { name: 'Finalize', exact: true })).toBeDisabled()
  await expect(figure(page, 'Jobs assigned')).toHaveText('119 of 124')
  await expect(figure(page, 'Trips')).toHaveText('3')

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(figure(page, 'Trips')).toHaveText('4')
  await expect(page.getByRole('button', { name: 'Finalize', exact: true })).toBeEnabled()
  await page.keyboard.press('Control+y')
  await expect(page.getByRole('button', { name: 'Finalize', exact: true })).toBeDisabled()

  await page.getByRole('button', { name: '1 problem to fix' }).click()
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Finalize plan' })).toBeDisabled()
  await page.getByRole('button', { name: 'Override…' }).click()
  await page.getByRole('button', { name: 'Allow overload' }).click()
  await expect(page.getByText('Enter a reason.')).toBeVisible()
  await page.getByRole('textbox', { name: /^Reason/ }).fill('Customer agreed to one truck')
  await page.getByRole('button', { name: 'Allow overload' }).click()
  await expect(card(page, '1956RH').getByText(/Customer agreed to one truck/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Finalize', exact: true })).toBeEnabled()
})

test('a forbidden drop is refused with the reason', async ({ page }) => {
  await openDemo(page)
  const job = page.getByRole('region', { name: 'Unassigned jobs' }).getByRole('button', { name: /KFC Nizwa/, expanded: false })
  await dragTo(page, job, card(page, '4620YM'), false)
  await expect(card(page, '4620YM').getByText(/has no permit NIZWA REGION/)).toBeVisible()
  await page.mouse.up()
  await expect(figure(page, 'Jobs assigned')).toHaveText('119 of 124')
})

test('stops: reorder by keyboard, lock, optimize again', async ({ page }) => {
  await openDemo(page)
  await card(page, '4620YM').getByRole('button', { name: /^T001303/ }).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('j')
  await expect(page.locator(':focus')).toContainText('KFC Mabela')
  await page.keyboard.press(']')
  const stops = card(page, '4620YM').locator('ol > li')
  await expect(stops.nth(1)).toContainText('KFC Mabela')
  await expect(page.locator(':focus')).toContainText('KFC Mabela')
  await dragTo(page, stops.nth(6).locator('[data-row]'), stops.nth(0))
  await card(page, '4620YM').getByRole('button', { name: 'More for T001303' }).click()
  await page.getByRole('menuitem', { name: 'Re-optimize this trip' }).click()
  await expect(page.getByText(/Route is .* km shorter/)).toBeVisible()
})

test('new plan by keyboard only, from wizard to finalized and reopened', async ({ page }) => {
  test.setTimeout(45_000)
  await page.goto('/planning')
  await expect(page.getByRole('link', { name: DEMO })).toBeVisible()
  await page.keyboard.press('n')
  await expect(page.getByLabel('Planning template')).toBeFocused()
  const press = async (name: string | RegExp) => {
    const b = page.getByRole('button', { name, exact: typeof name === 'string' })
    await expect(b).toBeEnabled()
    await b.focus()
    await page.keyboard.press('Enter')
  }
  await press('Next: Vehicles')
  await expect(page.getByLabel('Choose 1956RH')).toBeDisabled()
  for (const v of ['1765YM', '6880AK']) {
    await page.getByLabel(`Choose ${v}`).focus()
    await page.keyboard.press('Space')
  }
  await press('Next: Jobs')
  await expect(page.getByText('6 of 6 jobs selected')).toBeVisible()
  // Leaving and coming back keeps everything.
  await page.getByRole('link', { name: 'Orders', exact: true }).click()
  await page.getByRole('link', { name: 'Planning', exact: true }).click()
  await page.getByRole('link', { name: 'New plan' }).click()
  await expect(page.getByText('6 of 6 jobs selected')).toBeVisible()
  await press('Next: Review')
  await press('Generate plan')
  await expect(page.getByRole('heading', { name: /ILSQSR23122026/ })).toBeVisible()
  const [assigned, all] = (await figure(page, 'Jobs assigned').textContent())!.split(' of ').map(Number)
  const left = Number(/\((\d+)\)/.exec((await page.getByRole('heading', { name: /^Unassigned/ }).textContent())!)![1])
  expect(assigned! + left).toBe(all)

  // Move the first stop off its trip with M, then back with undo.
  await page.locator('#main').focus().catch(() => {})
  await page.keyboard.press('j')
  await page.keyboard.press('m')
  const dialog = page.getByRole('dialog', { name: 'Move to trip' })
  await dialog.getByRole('radio', { name: /No trip/ }).focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: `Unassigned (${left})` })).toBeHidden()
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('heading', { name: `Unassigned (${left})` })).toBeVisible()

  await press('Finalize')
  await press('Finalize plan')
  await expect(page.getByText('Finalized', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden()
  await press('More')
  await page.getByRole('menuitem', { name: 'Reopen plan…' }).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.type('Late orders')
  await page.getByRole('button', { name: 'Reopen plan' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Draft', { exact: true })).toBeVisible()
})

test('a change by someone else is shown before anything is replaced', async ({ page }) => {
  await openDemo(page)
  await page.getByRole('button', { name: /account|user/i }).first().click()
  await page.getByRole('menuitemcheckbox', { name: /Someone edits first/ }).click()
  await page.keyboard.press('Escape')
  await card(page, '4620YM').getByRole('button', { name: 'More for T001303' }).click()
  await page.getByRole('menuitem', { name: 'Move all jobs…' }).click()
  await page.getByRole('radio', { name: /No trip/ }).check()
  await page.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Someone else changed this plan' })).toBeVisible()
  await page.getByRole('button', { name: 'Replace it with my version' }).click()
  await expect(figure(page, 'Jobs assigned')).toHaveText('79 of 124')
})

for (const theme of ['dark', 'light'] as const) {
  test(`accessibility and map, ${theme}`, async ({ page }) => {
    test.setTimeout(45_000)
    await page.addInitScript((x) => localStorage.setItem('ils-tms.prefs', JSON.stringify({ theme: x })), theme)
    const check = async () => expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([])
    await openDemo(page, 'split')
    await expect(page.locator('.map-depot')).toBeVisible()
    await expect(page.locator('.map-pin:not(.map-town):not(.map-depot)').first()).toBeVisible()
    await card(page, '4620YM').getByRole('button', { name: /^T001303/ }).click()
    await check()
    await page.getByRole('button', { name: 'Timeline' }).click()
    await check()
    await page.getByRole('button', { name: 'Checklist' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.waitForTimeout(250)
    await check()
    await page.goto('/planning/new')
    await expect(page.getByLabel('Plan name')).toBeVisible()
    await check()
    await page.getByRole('button', { name: 'Next: Vehicles' }).click()
    await page.getByLabel('Choose 1765YM').check()
    await check()
    await page.getByRole('button', { name: 'Next: Jobs' }).click()
    await expect(page.getByText('6 of 6 jobs selected')).toBeVisible()
    await check()
  })
}

for (const [name, width, height] of [['phone', 390, 780], ['tablet', 820, 1100]] as const) {
  test(`fits a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    await page.goto('/planning')
    await page.getByRole('link', { name: DEMO }).click()
    await expect(page.locator('#trip-4620YM')).toBeVisible()
    await fits()
    await page.getByRole('button', { name: 'Unassigned (5)' }).click()
    await expect(page.getByRole('region', { name: 'Unassigned jobs' })).toBeVisible()
    await page.getByRole('button', { name: 'Map', exact: true }).click()
    await expect(page.locator('.map-depot')).toBeVisible()
    await page.goto('/planning/new')
    await expect(page.getByLabel('Plan name')).toBeVisible()
    await fits()
    await page.getByRole('button', { name: 'Next: Vehicles' }).click()
    await fits()
  })
}
