import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'

const alpha = '/portal/projects/sets-alpha'
const listPath = alpha + '/sets'
const api = '/api/v1/projects/sets-alpha'
const suite = (id: string, version: string, lang = 'zh') => listPath + '/' + id + '/versions/' + version + '?lang=' + lang
const fixturePath = process.env.KEI_TEST_SETS_FIXTURE
const operator = process.env.KEI_HUB_OPERATOR
const operatorSecret = process.env.KEI_HUB_OPERATOR_PASSWORD
const secret = process.env.KEI_TEST_SETS_SECRET
test.skip(!fixturePath || !operator || !operatorSecret || !secret, 'Requires isolated test-set fixture and accounts')

async function login(page: Page, user = operator!, password = operatorSecret!) {
  const response = await page.request.post('/api/v1/auth/login', { data: { email: user, password } })
  expect(response.status()).toBe(200)
}

async function changeFixture(command: 'move' | 'revoke-reader' | 'revoke-return-reader' | 'restore-return-reader') {
  await promisify(execFile)(process.env.KEI_TEST_SETS_PYTHON!, [
    '-X', 'utf8', '-B', process.env.KEI_TEST_SETS_SEED!, command,
  ], { env: process.env, windowsHide: true })
}

async function snap(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: info.outputPath(name + '.png'), fullPage: true, animations: 'disabled' })
}

test('P01 及侧栏进入真实 P03，六卡分页、同名、版本、搜索与排序', async ({ page }, info) => {
  await login(page)
  await page.goto(alpha + '/overview?lang=zh')
  await page.getByRole('link', { name: '打开评测集' }).click()
  await expect(page).toHaveURL(listPath + '?lang=zh')
  const cards = page.getByRole('group', { name: '评测集列表' })
  await expect(cards.getByRole('article')).toHaveCount(6)
  await expect(cards.getByRole('link', { name: '03 同名评测集' })).toHaveCount(2)
  expect(await cards.getByRole('link', { name: '03 同名评测集' }).evaluateAll(links =>
    links.map(link => new URL((link as HTMLAnchorElement).href).pathname))).toEqual([
    listPath + '/same-a/versions/v1', listPath + '/same-b/versions/v1',
  ])
  await expect(cards.getByRole('link', { name: '01 门店库存' })).toHaveAttribute('href', suite('stock', 'v10'))
  await snap(page, info, 'set-list-zh')

  await page.getByRole('button', { name: '下一页' }).click()
  await expect(cards.getByRole('article')).toHaveCount(1)
  await expect(cards.getByRole('link', { name: '99 翻页目标' })).toBeVisible()
  await page.getByRole('searchbox', { name: '搜索评测集' }).fill('库存')
  await expect(cards.getByRole('article')).toHaveCount(1)
  await page.getByLabel('版本筛选').click()
  await page.getByRole('menuitem', { name: 'v2', exact: true }).click()
  await expect(cards.getByRole('link', { name: '01 门店库存' })).toHaveAttribute('href', suite('stock', 'v2'))
  await page.getByLabel('版本筛选').click()
  await page.getByRole('menuitem', { name: '所有版本', exact: true }).click()
  await page.getByRole('searchbox', { name: '搜索评测集' }).fill('')
  await page.getByLabel('排序').click()
  await page.getByRole('menuitem', { name: '名称降序', exact: true }).click()
  await expect(cards.getByRole('article').first().getByRole('link', { name: '99 翻页目标' })).toBeVisible()
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await expect(page.getByRole('heading', { name: 'Test sets', exact: true })).toBeVisible()
  await expect(page.getByLabel('Sort', { exact: true })).toHaveAttribute('data-choice-value', 'desc')
  await page.getByRole('searchbox', { name: 'Search test sets' }).fill('NO-SET-MATCH')
  await expect(page.getByText('No matching test sets.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('combobox', { name: 'Search workspace' }).fill('库存')
  const option = page.getByRole('option').filter({ hasText: 'stock / v2' })
  await expect(option).toBeVisible()
  await option.click()
  await expect(page).toHaveURL(suite('stock', 'v2', 'en'))
  await expect(page.getByText('Full version 4', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Test sets', exact: true }).click()
  await expect(page).toHaveURL(listPath + '?lang=en')
  await page.setViewportSize({ width: 360, height: 820 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.getByRole('group', { name: 'Test set list' }).getByRole('article')).toHaveCount(6)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await page.screenshot({ path: info.outputPath('set-list-en-360.png'), animations: 'disabled' })
  const scrolled = page.getByRole('group', { name: 'Test set list' }).getByRole('article').nth(4)
  const scrolledLink = scrolled.getByRole('link').first()
  await scrolledLink.scrollIntoViewIfNeeded()
  const y = await page.evaluate(() => window.scrollY)
  expect(y).toBeGreaterThan(0)
  await scrolled.getByRole('link', { name: 'Evaluate', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Use in new evaluation' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Back to test sets' }).click()
  await expect(scrolledLink).toBeFocused()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
})

test('P03 详情返回保留页码、筛选、排序和焦点，移动或消失仍安全', async ({ page }) => {
  await login(page)
  await page.goto(listPath + '?lang=zh')
  await page.getByRole('button', { name: '下一页' }).click()
  const card = page.getByRole('link', { name: '99 翻页目标' })
  await card.focus()
  const oldY = await page.evaluate(() => window.scrollY)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: '99 翻页目标' })).toBeVisible()
  await page.goBack()
  await expect(page.getByLabel('页码', { exact: true })).toHaveValue('2')
  await expect(card).toBeFocused()
  await expect(page.getByText('刚刚查看', { exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(oldY)
  await card.click()
  await expect(page.getByRole('heading', { name: '99 翻页目标' })).toBeVisible()
  await changeFixture('move')
  await page.getByRole('link', { name: '返回评测集' }).click()
  const moved = page.getByRole('link', { name: '00 Moved test set' })
  await expect(moved).toBeFocused()
  await expect(page.getByLabel('页码', { exact: true })).toHaveValue('1')
  await expect(moved).toHaveAttribute('href', suite('sets-last', 'v2'))
  await moved.click()
  await expect(page.getByRole('heading', { name: '00 Moved test set' })).toBeVisible()
  await page.route('**' + api + '/suite-versions', async route => {
    const upstream = await route.fetch()
    const versions = await upstream.json() as {suite_id: string}[]
    await route.fulfill({ response: upstream, json: versions.filter(item => item.suite_id !== 'sets-last') })
  })
  await page.getByRole('link', { name: '返回评测集' }).click()
  await expect(page.getByRole('group', { name: '评测集列表' })).toBeFocused()
  await expect(moved).toHaveCount(0)
  await expect(page.getByText('刚刚查看', { exact: true })).toHaveCount(0)
})

test('P04 原文、题本版本、单位、筛选、选中及本地草稿在实际页面对应', async ({ page }, info) => {
  await login(page)
  await page.goto(suite('stock', 'v2'))
  await expect(page.getByText('整版题目 4', { exact: true })).toBeVisible()
  const evidence = page.locator('.test-sets-question')
  await expect(evidence.getByText('20件', { exact: true })).toBeVisible()
  await expect(evidence.locator('figcaption')).toContainText('stock-ledger / v2 · 第 2 页')
  await expect(evidence.locator('blockquote')).toHaveText('在库30件，已预留8件，不可售2件')
  await snap(page, info, 'stock-v2-desktop')
  await page.goto(suite('stock', 'v10'))
  await expect(evidence.locator('figcaption')).toContainText('stock-ledger / v10 · 第 8 页')
  const tabs = page.getByRole('group', { name: '切换视图' })
  await tabs.getByRole('button', { name: '逐题核对' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(tabs.getByRole('button', { name: '表格管理' })).toBeFocused()
  await expect.poll(() => tabs.locator('.tab-mark').evaluate(mark => Math.round(mark.getBoundingClientRect().width)))
    .toBeGreaterThan(30)
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(5)
  await page.getByRole('checkbox', { name: '选择 m01' }).check()
  await page.getByRole('searchbox', { name: '搜索题目' }).fill('m02')
  await expect(page.getByText('未显示 1')).toBeVisible()
  await page.getByRole('checkbox', { name: '选择 m02' }).check()
  await page.getByRole('button', { name: '复制到草稿' }).click()
  await page.getByRole('button', { name: '本地草稿 · 2' }).click()
  const draft = page.getByRole('dialog')
  await expect(draft.getByText('m01', { exact: true })).toBeVisible()
  await expect(draft.getByText('m02', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('searchbox', { name: '搜索题目' }).fill('NONE-MATCHES')
  await expect(page.getByText('没有找到匹配的题目。')).toBeVisible()
  await page.getByRole('button', { name: '清空搜索与筛选' }).click()
  await page.getByLabel('题目筛选').click()
  await page.getByRole('menuitem', { name: '未绑定原文', exact: true }).click()
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(2)
  await page.getByRole('button', { name: '核对 m04' }).click()
  await expect(page.getByRole('button', { name: /m04/ })).toBeFocused()
  await expect(evidence.getByText('此题本版本未绑定原文。')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: '本地草稿 · 0' })).toBeVisible()

  const dataset = JSON.parse(await readFile(fixturePath!, 'utf8'))
  await page.setViewportSize({ width: 360, height: 820 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(suite('refund', 'v1', 'en'))
  for (const [setId, version] of [['refund','v1'], ['stock','v2']]) {
    await page.goto(suite(setId, version, 'en'))
    for (const item of dataset.mapped[setId + '/' + version].slice(0, 3)) {
      await page.getByRole('group', { name: 'Cases', exact: true }).getByRole('button', { name: new RegExp(item.case) }).click()
      await expect(evidence.getByText(item.correct, { exact: true })).toBeVisible()
      await expect(evidence.locator('figcaption')).toContainText(item.reference.source_id + ' / ' + item.reference.version_id)
      await expect(evidence.locator('figcaption')).toContainText('Page ' + item.reference.page)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await snap(page, info, setId + '-en-360')
  }
})

test('P04 对照发布场景的四题和两题分母，P02 只承接明确单题', async ({ page }, info) => {
  await login(page)
  const record = JSON.parse(await readFile(fixturePath!, 'utf8'))
  const select = async () => {
    const picker = page.getByRole('dialog')
    await picker.getByLabel('评测场景').selectOption(record.scenario)
    await picker.getByLabel('已发布场景版本').selectOption(String(record.scenarios[0]))
    return picker
  }
  await page.goto(suite('stock', 'v2'))
  await page.getByRole('button', { name: '新建评测' }).click()
  let picker = await select()
  await expect(picker.getByText(/发布场景子集 2 \/ 4/)).toBeVisible()
  await expect(picker.getByText('所选范围超出该发布场景的题目。')).toBeVisible()
  await picker.getByLabel('带入范围').selectOption('scenario')
  await picker.getByRole('link', { name: '带入新建评测' }).click()
  await expect(page.getByText(/当前入口仅支持单题/)).toBeVisible()
  await expect(page.getByText(/发布场景子集 · stock \/ v2 · 题目 2/)).toBeVisible()
  await expect(page.getByRole('radio', { name: '调用助手' })).toHaveCount(0)
  await snap(page, info, 'scenario-subset-retained')
  await page.getByRole('link', { name: '返回评测集' }).click()
  await page.getByRole('button', { name: '表格管理' }).click()
  await page.getByRole('checkbox', { name: '选择 m02' }).check()
  await page.getByRole('button', { name: '新建评测' }).click()
  picker = await select()
  await picker.getByLabel('带入范围').selectOption('selected')
  await picker.getByRole('link', { name: '带入新建评测' }).click()
  await expect(page).toHaveURL(new RegExp('/evaluations/new\\?.*case=m02'))
  await expect(page.getByLabel('选择试跑题目')).toHaveValue('m02')
  await expect(page.getByLabel('选择试跑题目')).toBeDisabled()
  await expect(page.getByRole('radio', { name: '导入评测记录' })).toBeDisabled()
  await expect(page.getByText(/stock \/ v2 · 题目 1/)).toBeVisible()
  expect(await page.evaluate(() => location.href)).not.toContain('酸奶')
  await snap(page, info, 'p02-fixed-case')
  await page.goto(suite('refund', 'v1'))
  await page.getByRole('button', { name: '新建评测' }).click()
  picker = await select()
  await expect(picker.getByText('当前范围没有适用的发布场景版本。')).toBeVisible()
  await expect(picker.getByRole('link', { name: '带入新建评测' })).toHaveCount(0)
  await expect(page.getByRole('radio', { name: '调用助手' })).toHaveCount(0)
})

test('P03/P04 503 和真空分别可识别，详情失败返回后列表保留筛选', async ({ page }, info) => {
  await login(page)
  await page.goto('/portal/projects/sets-empty/sets?lang=zh')
  await expect(page.getByText('这个项目暂无已发布评测集。')).toBeVisible()
  await page.route('**' + api + '/suite-versions', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.goto(listPath + '?lang=zh')
  await expect(page.getByText('暂时无法读取评测集。')).toBeVisible()
  await snap(page, info, 'list-failure')
  await page.getByRole('button', { name: '重试读取' }).click()
  await page.getByRole('searchbox', { name: '搜索评测集' }).fill('电商')
  await page.route('**' + api + '/suites/refund/versions/v1', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.getByRole('link', { name: '02 电商退款' }).click()
  await expect(page.getByText('暂时无法读取此发布版本。')).toBeVisible()
  await page.getByRole('button', { name: '重试读取' }).click()
  await expect(page.getByRole('heading', { name: '02 电商退款' })).toBeVisible()
  await page.getByRole('link', { name: '返回评测集' }).click()
  await expect(page.getByRole('searchbox', { name: '搜索评测集' })).toHaveValue('电商')
  await expect(page.getByRole('link', { name: '02 电商退款' })).toBeFocused()
  let missingReads = 0
  page.on('request', request => {
    if (new URL(request.url()).pathname === api + '/suites/stock/versions/no-longer-published') missingReads++
  })
  await page.goto(suite('stock', 'no-longer-published'))
  await expect(page.getByText('暂时无法读取此发布版本。')).toBeVisible()
  await expect(page.locator('.test-sets-question')).toHaveCount(0)
  expect(missingReads).toBe(1)
})

test('只读可查题本，换号、跨项目和撤权使私有列表及本地草稿失效', async ({ page }) => {
  const writes: string[] = []
  const privateReads: string[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/v1/projects/') && request.method() !== 'GET') writes.push(path)
    if (path.includes('/suites/') || path.endsWith('/suite-versions')) privateReads.push(path)
  })
  await login(page, 'sets-reader@example.test', secret!)
  await page.goto(suite('stock', 'v2'))
  await page.getByRole('button', { name: '复制到草稿' }).click()
  await expect(page.getByRole('button', { name: '本地草稿 · 1' })).toBeVisible()
  await page.goto('/portal/projects/sets-beta/sets/stock/versions/v2?lang=zh')
  await expect(page.getByText('项目不存在或无权访问。')).toBeVisible()
  expect(privateReads.some(path => path.includes('sets-beta'))).toBe(false)
  await page.request.post('/api/v1/auth/logout')
  await login(page, 'sets-peer@example.test', secret!)
  await page.goto('/portal/projects/sets-beta/sets/stock/versions/v2?lang=zh')
  await expect(page.getByRole('heading', { name: '乙项目同号题本' })).toBeVisible()
  await expect(page.getByRole('button', { name: '本地草稿 · 0' })).toBeVisible()
  await page.goto(suite('stock', 'v2'))
  await expect(page.getByText('项目不存在或无权访问。')).toBeVisible()

  await page.request.post('/api/v1/auth/logout')
  await login(page, 'sets-reader@example.test', secret!)
  await page.goto(suite('stock', 'v2'))
  await expect(page.getByRole('heading', { name: '01 门店库存' })).toBeVisible()
  await changeFixture('revoke-reader')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('项目不存在或无权访问。')).toBeVisible()
  await expect(page.locator('.test-sets-question')).toHaveCount(0)
  expect(writes).toEqual([])
})

function gate() {
  let release!: () => void
  const promise = new Promise<void>(resolve => { release = resolve })
  return { promise, release }
}

function transferPicker(page: Page) {
  return page.getByRole('dialog', { name: '带入新建评测' })
}

async function setTransfer(page: Page, scenario: string, revision: number) {
  await page.getByRole('button', { name: '新建评测' }).click()
  const picker = transferPicker(page)
  await picker.getByLabel('评测场景').selectOption(scenario)
  await picker.getByLabel('已发布场景版本').selectOption(String(revision))
  return picker
}

for (const checked of [true, false]) {
  test(`返修范围 ${checked ? '有旧勾选时改版本' : '无旧勾选时改场景'}保留显式子集并核 P02 资格`, async ({ page }, info) => {
    await login(page)
    const projectWrites: string[] = []
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith(api) && request.method() !== 'GET') projectWrites.push(request.method())
    })
    const { scenario, alternate, scenarios } = JSON.parse(await readFile(fixturePath!, 'utf8'))
    await page.goto(suite('stock', 'v2'))
    if (checked) {
      await page.getByRole('button', { name: '表格管理' }).click()
      await page.getByRole('checkbox', { name: '选择 m02' }).check()
    }
    const picker = await setTransfer(page, scenario, scenarios[0])
    const scope = picker.getByLabel('带入范围')
    const carry = picker.getByRole('link', { name: '带入新建评测' })
    await expect(picker.getByText(/发布场景子集 2 \/ 4/)).toBeVisible()
    await scope.selectOption('scenario')
    await expect(carry).toBeVisible()
    const old = gate()
    const responseReady = gate()
    const released = gate()
    const delayed = api + '/scenarios/' + (checked ? scenario + '/versions/' + scenarios[1] : alternate + '/versions/1')
    let responseOutcome = 'pending'
    await page.route(url => url.pathname === delayed, async route => {
      const response = await route.fetch()
      expect(response.status()).toBe(200)
      responseReady.release()
      await old.promise
      responseOutcome = await route.fulfill({ response }).then(() => 'delivered', () => 'cancelled')
      released.release()
    }, { times: 1 })
    try {
      if (checked) await picker.getByLabel('已发布场景版本').selectOption(String(scenarios[1]))
      else {
        await picker.getByLabel('评测场景').selectOption(alternate)
        await expect(carry).toHaveCount(0)
        await picker.getByLabel('已发布场景版本').selectOption('1')
      }
      await responseReady.promise
      await expect(scope).toHaveValue('scenario')
      await expect(carry).toHaveCount(0)
      const confirm = picker.getByRole('button', { name: '确认此场景子集' })
      if (checked) {
        await picker.getByLabel('已发布场景版本').selectOption(String(scenarios[2]))
        await expect(picker.getByText(/发布场景子集 1 \/ 4/)).toBeVisible()
      }
      old.release()
      await released.promise
      await expect(confirm).toBeVisible()
      await expect(carry).toHaveCount(0)
      await confirm.click()
      await expect(picker.getByText(checked ? '带入题目 1 · m02' : '带入题目 1 · m03')).toBeVisible()
      await carry.click()
      const context = page.locator('.test-sets-transfer-status')
      await expect(context).toContainText('发布场景子集 · stock / v2 · 题目 1')
      await expect(context).toContainText(checked ? 'm02' : 'm03')
      await expect(context).toContainText(checked ? `${scenario} / ${scenarios[2]}` : `${alternate} / 1`)
      await expect(context).toContainText(/当前入口仅支持单题/)
      await expect(page.getByRole('radio', { name: '调用助手' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: '确认本次预览条件（不执行）' })).toHaveCount(0)
      await snap(page, info, checked ? 'version-subset-p02' : 'alternate-subset-p02')

      if (checked) {
        await page.goBack()
        await expect(page.getByRole('checkbox', { name: '选择 m02' })).toBeChecked()
        await page.getByRole('button', { name: '新建评测' }).click()
        await expect(picker.getByLabel('带入范围')).toHaveValue('scenario')
        await expect(picker.getByLabel('已发布场景版本')).toHaveValue(String(scenarios[2]))
        await scope.selectOption('selected')
        await carry.click()
        await expect(context).toContainText(`${scenario} / ${scenarios[2]}`)
        await expect(context).toContainText('勾选题目 · stock / v2 · 题目 1 · m02')
        await expect(page.getByLabel('选择试跑题目')).toHaveValue('m02')
        await expect(page.getByLabel('选择试跑题目')).toBeDisabled()
        await expect(page.getByRole('radio', { name: '调用助手' })).toBeVisible()
        await expect(page.getByRole('button', { name: '确认本次预览条件（不执行）' })).toBeEnabled()
      }
      expect(projectWrites).toEqual([])
    } finally {
      old.release()
      await info.attach('snapshot-release', {
        body: JSON.stringify({ endpoint: delayed, outcome: responseOutcome }), contentType: 'application/json',
      })
    }
  })
}

test('返修返回 404 和 503 保留待修正选择，P02 链接返回可继续', async ({ page }, info) => {
  await login(page)
  const { scenario, scenarios } = JSON.parse(await readFile(fixturePath!, 'utf8'))
  await page.goto(suite('stock', 'v2'))
  await page.getByRole('button', { name: '表格管理' }).click()
  await page.getByRole('searchbox', { name: '搜索题目' }).fill('m02')
  await page.getByRole('checkbox', { name: '选择 m02' }).check()
  const failed = api + '/scenarios/' + scenario + '/versions/' + scenarios[0]
  const checking = gate()
  const recheckStarted = gate()
  const failures: number[] = []
  let holdList = false
  let failInEvaluation = false
  await page.route(url => url.pathname === '/api/v1/projects', async route => {
    if (holdList) {
      holdList = false
      recheckStarted.release()
      await checking.promise
    }
    await route.continue()
  })
  await page.route(url => url.pathname === failed, async route => {
    if (failInEvaluation) {
      failInEvaluation = false
      failures.push(503)
      await route.fulfill({ status: 503, json: {} })
      return
    }
    if (failures.length < 2) {
      const status = failures.length === 0 ? 404 : 503
      failures.push(status)
      if (status === 404) holdList = true
      await route.fulfill({ status, json: {} })
      return
    }
    failures.push(200)
    await route.continue()
  })
  try {
    const picker = await setTransfer(page, scenario, scenarios[0])
    await recheckStarted.promise
    await expect(page.getByText('正在核对项目访问权限…')).toBeVisible()
    await expect(picker).toHaveCount(0)
    checking.release()
    await expect(picker.getByText('无法读取场景快照。')).toBeVisible()
    await expect(picker.getByLabel('评测场景')).toHaveValue(scenario)
    await expect(picker.getByLabel('已发布场景版本')).toHaveValue(String(scenarios[0]))
    await expect(picker.getByLabel('带入范围')).toHaveValue('selected')
    expect(failures).toEqual([404])
    await snap(page, info, 'snapshot-404-retained')
    await picker.getByRole('button', { name: '重试读取' }).click()
    await expect(picker.getByText('无法读取场景快照。')).toBeVisible()
    expect(failures).toEqual([404, 503])
    await expect(picker.getByRole('link', { name: '带入新建评测' })).toHaveCount(0)
    await picker.getByRole('button', { name: '重试读取' }).click()
    const carry = picker.getByRole('link', { name: '带入新建评测' })
    await expect(carry).toBeVisible()
    failInEvaluation = true
    await carry.click()
    await expect(page.getByText('无法核对选定版本。请重试或返回重新选择。')).toBeVisible()
    await expect(page.getByLabel('选择试跑题目')).toHaveCount(0)
    await page.getByRole('link', { name: '返回评测集' }).click()
    await expect(page.getByRole('searchbox', { name: '搜索题目' })).toHaveValue('m02')
    await expect(page.getByRole('checkbox', { name: '选择 m02' })).toBeChecked()
    await page.getByRole('button', { name: '新建评测' }).click()
    await expect(picker.getByLabel('评测场景')).toHaveValue(scenario)
    await expect(picker.getByLabel('已发布场景版本')).toHaveValue(String(scenarios[0]))
    await expect(picker.getByLabel('带入范围')).toHaveValue('selected')
    await expect(carry).toBeVisible()
    await snap(page, info, 'return-retained-selection')
    failInEvaluation = true
    await carry.click()
    await expect(page.getByText('无法核对选定版本。请重试或返回重新选择。')).toBeVisible()
    await page.locator('.test-sets-transfer-status').getByRole('button', { name: '重试读取' }).click()
    await expect(page.getByLabel('选择试跑题目')).toHaveValue('m02')
  } finally {
    checking.release()
    await info.attach('snapshot-failures', { body: JSON.stringify(failures), contentType: 'application/json' })
  }
})

test('返修返回 同项目换号后旧的带入和勾选不可恢复', async ({ page, context }) => {
  await login(page)
  const { scenario, scenarios } = JSON.parse(await readFile(fixturePath!, 'utf8'))
  await page.goto(suite('stock', 'v2'))
  await page.getByRole('button', { name: '表格管理' }).click()
  await page.getByRole('checkbox', { name: '选择 m02' }).check()
  const picker = await setTransfer(page, scenario, scenarios[0])
  await picker.getByRole('link', { name: '带入新建评测' }).click()
  await expect(page.getByLabel('选择试跑题目')).toHaveValue('m02')
  const peer = await context.newPage()
  await peer.goto(listPath + '?lang=en')
  await peer.getByRole('button', { name: /Account menu/ }).click()
  await peer.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
  await peer.goto('/login?lang=en')
  await peer.getByLabel('Work email or local username', { exact: true }).fill('sets-return-reader@example.test')
  await peer.getByLabel('Password', { exact: true }).fill(secret!)
  await peer.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(peer.getByRole('button', { name: 'Account menu · Sets return reader' })).toBeVisible()
  await page.bringToFront()
  await peer.close()
  await expect(page.getByText(/此选择已不可用/)).toBeVisible()
  await expect(page.getByLabel('选择试跑题目')).toHaveCount(0)
  await page.goBack()
  await expect(page.getByRole('heading', { name: '01 门店库存' })).toBeVisible()
  await page.getByRole('button', { name: '表格管理' }).click()
  await expect(page.getByRole('checkbox', { name: '选择 m02' })).not.toBeChecked()
  await page.getByRole('button', { name: '新建评测' }).click()
  await expect(picker.getByLabel('带入范围')).toHaveValue('whole')
  await expect(picker.getByLabel('评测场景')).toHaveValue('')
})

test('返修返回 已撤权的 P02 历史不可恢复原选择', async ({ page }) => {
  await login(page, 'sets-return-reader@example.test', secret!)
  const { scenario, scenarios } = JSON.parse(await readFile(fixturePath!, 'utf8'))
  await page.goto(suite('stock', 'v2'))
  await page.getByRole('button', { name: '表格管理' }).click()
  await page.getByRole('checkbox', { name: '选择 m02' }).check()
  const picker = await setTransfer(page, scenario, scenarios[0])
  await picker.getByRole('link', { name: '带入新建评测' }).click()
  await expect(page.locator('.test-sets-transfer-status')).toContainText('m02')
  await changeFixture('revoke-return-reader')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('项目不存在或无权访问。')).toBeVisible()
  await page.goBack()
  await expect(page.getByText('项目不存在或无权访问。')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: '选择 m02' })).toHaveCount(0)
  await expect(transferPicker(page)).toHaveCount(0)
})

async function carryStockCase(page: Page) {
  const { scenario, scenarios } = JSON.parse(await readFile(fixturePath!, 'utf8'))
  await page.getByRole('button', { name: '表格管理' }).click()
  await page.getByRole('checkbox', { name: '选择 m02' }).check()
  const picker = await setTransfer(page, scenario, scenarios[0])
  await picker.getByRole('link', { name: '带入新建评测' }).click()
  await expect(page.getByLabel('选择试跑题目')).toHaveValue('m02')
  await expect(page.getByLabel('选择试跑题目')).toBeDisabled()
}

function activeCarryEntry(page: Page) {
  return page.evaluate(() => ({
    key: history.state.key as string,
    transferKey: history.state.usr?.testSetTransferKey as string,
    transfer: history.state.usr?.testSetTransfer as { ids: string[]; returnKey: string; project: string },
    url: location.pathname + location.search,
  }))
}

for (const boundary of ['切换项目', '同账号重登', '撤权后重授'] as const) {
  test(`四版跨访问 ${boundary} 后旧 P02 历史失效并可重新带入`, async ({ page, context }, info) => {
    test.setTimeout(75_000)
    const reader = boundary === '撤权后重授'
    await login(page, reader ? 'sets-return-reader@example.test' : operator!, reader ? secret! : operatorSecret!)
    await page.goto(suite('stock', 'v2'))
    const principal = await (await page.request.get('/api/v1/auth/me')).json()
    await carryStockCase(page)
    const oldEntry = await activeCarryEntry(page)
    expect(oldEntry.key).toBeTruthy()
    expect(oldEntry.transfer).toMatchObject({ ids: ['m02'], returnKey: expect.any(String), project: 'sets-alpha' })
    const reads: string[] = []
    const writes: string[] = []
    let tracing = false
    page.on('request', request => {
      const path = new URL(request.url()).pathname
      if (path.startsWith('/api/v1/projects/') && request.method() !== 'GET') writes.push(path)
      if (tracing && (path.startsWith(api + '/suites/') || path.startsWith(api + '/scenarios/'))) reads.push(path)
    })

    if (boundary === '切换项目') {
      for (const project of ['sets-empty', 'sets-alpha']) {
        await page.getByRole('button', { name: /切换项目/ }).click()
        await page.getByRole('menuitem').filter({ has: page.getByText(project, { exact: true }) }).click()
        await expect(page).toHaveURL(new RegExp('/portal/projects/' + project + '/overview'))
      }
      await page.goBack({ waitUntil: 'commit' })
      await expect(page).toHaveURL(/\/sets-empty\/overview/)
    } else if (boundary === '同账号重登') {
      await page.getByRole('link', { name: '返回评测集' }).click()
      await expect(page.getByRole('heading', { name: '01 门店库存' })).toBeVisible()
      const peer = await context.newPage()
      try {
        await peer.goto(listPath + '?lang=en')
        await peer.getByRole('button', { name: /Account menu/ }).click()
        await peer.getByRole('menuitem', { name: 'Sign out' }).click()
        await expect(page.getByRole('link', { name: '前往登录工作台' })).toBeVisible()
        await peer.goto('/login?lang=en')
        await peer.getByLabel('Work email or local username', { exact: true }).fill(operator!)
        await peer.getByLabel('Password', { exact: true }).fill(operatorSecret!)
        await peer.getByRole('button', { name: 'Sign in', exact: true }).click()
        await expect(peer.getByRole('button', { name: /Account menu/ })).toBeVisible()
        await page.bringToFront()
        await expect(page.getByRole('heading', { name: '01 门店库存' })).toBeVisible()
      } finally {
        await peer.close()
      }
    } else {
      await changeFixture('revoke-return-reader')
      try {
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        await expect(page.getByText('项目不存在或无权访问。')).toBeVisible()
        await expect(page.getByLabel('选择试跑题目')).toHaveCount(0)
        await page.goBack({ waitUntil: 'commit' })
        await expect(page.getByText('项目不存在或无权访问。')).toBeVisible()
      } finally {
        await changeFixture('restore-return-reader')
      }
      await page.getByRole('button', { name: '重试读取' }).click()
      await expect(page.getByRole('heading', { name: '01 门店库存' })).toBeVisible()
    }

    const after = await (await page.request.get('/api/v1/auth/me')).json()
    expect(after.user.id).toBe(principal.user.id)
    tracing = true
    if (reader) await page.goForward({ waitUntil: 'commit' })
    else await page.goBack({ waitUntil: 'commit' })
    const restored = await activeCarryEntry(page)
    expect(restored).toEqual(oldEntry)
    const unavailable = page.getByText('此选择已不可用，请返回评测集重新选择。')
    const preview = page.getByLabel('选择试跑题目')
    await expect(unavailable.or(preview).first()).toBeVisible()
    const selectionText = await page.locator('.test-sets-transfer-status').innerText()
    await info.attach('old-history-entry', { body: JSON.stringify({
      boundary, oldEntry, restored, samePrincipal: true, reads, writes, selectionText,
      preview: await preview.count() ? await preview.inputValue() : null,
    }), contentType: 'application/json' })
    await snap(page, info, 'old-history')
    await expect(unavailable).toBeVisible()
    await expect(preview).toHaveCount(0)
    expect(selectionText).not.toMatch(/stock|m02/)
    expect(reads).toEqual([])
    tracing = false

    await page.getByRole('link', { name: '返回评测集' }).click()
    await expect(page).toHaveURL(listPath + '?lang=zh')
    await page.getByLabel('版本筛选').click()
    await page.getByRole('menuitem', { name: 'v2', exact: true }).click()
    await page.getByRole('link', { name: '01 门店库存' }).click()
    await carryStockCase(page)
    expect((await activeCarryEntry(page)).key).not.toBe(oldEntry.key)
    expect(writes).toEqual([])
    await snap(page, info, 'explicit-selection')
  })
}

test('四版同次访问的浏览器往返、P02 语言切换及链接返回保留本次选择', async ({ page }, info) => {
  await login(page)
  await page.goto(suite('stock', 'v2'))
  await carryStockCase(page)
  const first = await activeCarryEntry(page)
  await page.goBack({ waitUntil: 'commit' })
  await expect(page.getByRole('checkbox', { name: '选择 m02' })).toBeChecked()
  await page.goForward({ waitUntil: 'commit' })
  await expect(page.getByLabel('选择试跑题目')).toHaveValue('m02')
  expect(await activeCarryEntry(page)).toEqual(first)
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await expect(page.getByLabel('Trial case')).toHaveValue('m02')
  await page.getByRole('link', { name: 'Back to test set' }).click()
  await expect(page.getByRole('checkbox', { name: 'Select m02' })).toBeChecked()
  await snap(page, info, 'valid-return')
})

for (const [returnBy, subset] of [['链接返回', false], ['浏览器后退', false], ['链接返回', true]] as const) {
  test(`五版 P04 返回后切语言 ${returnBy}保留原 P02 条目和${subset ? '场景子集限制' : '单题预览'}`, async ({ page }, info) => {
    test.setTimeout(65_000)
    await login(page)
    const { scenario, scenarios } = JSON.parse(await readFile(fixturePath!, 'utf8'))
    await page.goto(suite('stock', 'v2'))
    await page.getByRole('searchbox', { name: '搜索题目' }).fill('m02')
    const origin = await page.evaluate(() => String(history.state?.key ?? 'default'))
    if (subset) {
      await page.getByRole('button', { name: '表格管理' }).click()
      await page.getByRole('checkbox', { name: '选择 m02' }).check()
      const picker = await setTransfer(page, scenario, scenarios[2])
      await picker.getByLabel('带入范围').selectOption('scenario')
      await picker.getByRole('link', { name: '带入新建评测' }).click()
    } else {
      await carryStockCase(page)
    }
    const first = await activeCarryEntry(page)
    expect(first.transferKey).toBeTruthy()
    expect(first.transfer).toMatchObject({ ids: ['m02'], returnKey: origin, project: 'sets-alpha' })
    const selection = page.locator('.test-sets-transfer-status')
    const preview = page.getByLabel('选择试跑题目')
    const unavailable = page.getByText('此选择已不可用，请返回评测集重新选择。')
    const limitation = page.getByText(/当前入口仅支持单题/)
    const confirm = page.getByRole('button', { name: '确认本次预览条件（不执行）' })
    await expect(selection).toContainText('stock / v2 · 题目 1 · m02')
    if (subset) {
      await expect(limitation).toBeVisible()
      await expect(preview).toHaveCount(0)
    } else {
      await expect(confirm).toBeEnabled()
    }
    await snap(page, info, 'original-p02')

    const requests: { phase: string; method: string; path: string }[] = []
    const responses: { phase: string; path: string; status: number }[] = []
    let phase = 'return'
    page.on('request', request => {
      const path = new URL(request.url()).pathname
      if (path.startsWith('/api/v1/projects')) requests.push({ phase, method: request.method(), path })
    })
    page.on('response', response => {
      const path = new URL(response.url()).pathname
      if (path.startsWith('/api/v1/projects')) responses.push({ phase, path, status: response.status() })
    })
    const viaLink = returnBy === '链接返回'
    if (viaLink) await page.getByRole('link', { name: '返回评测集' }).click()
    else await page.goBack({ waitUntil: 'commit' })
    await expect(page).toHaveURL(suite('stock', 'v2'))
    const measureReturn = () => page.evaluate(() => ({
      key: String(history.state?.key ?? 'default'),
      marker: history.state?.usr?.testSetReturn ?? null,
    }))
    const returned = await measureReturn()
    if (viaLink) {
      expect(returned.key).not.toBe(origin)
      expect(returned.marker).toBe(first.transferKey)
    } else {
      expect(returned).toEqual({ key: origin, marker: null })
    }

    const trips = []
    for (const lang of ['en', 'zh'] as const) {
      phase = 'p04-' + lang
      await page.getByRole('button', { name: lang === 'en' ? 'Switch to English' : '切换中文' }).click()
      await expect(page).toHaveURL(suite('stock', 'v2', lang))
      await expect.soft(page.getByRole('searchbox', { name: lang === 'en' ? 'Search cases' : '搜索题目' })).toHaveValue('m02')
      await expect.soft(page.getByRole('button', { name: lang === 'en' ? 'Manage cases' : '表格管理' })).toHaveAttribute('aria-pressed', 'true')
      await expect.soft(page.getByRole('checkbox', { name: lang === 'en' ? 'Select m02' : '选择 m02' })).toBeChecked()
      const translated = await measureReturn()
      await snap(page, info, 'p04-' + lang)
      phase = 'p02-' + lang
      if (viaLink) await page.goBack({ waitUntil: 'commit' })
      else await page.goForward({ waitUntil: 'commit' })
      const same = await activeCarryEntry(page)
      expect(same).toEqual(first)
      await expect(unavailable.or(subset ? limitation : preview).first()).toBeVisible()
      trips.push({ translated, same, selection: await selection.innerText(),
        preview: await preview.count() ? await preview.inputValue() : null })
      await snap(page, info, 'same-p02-' + lang)
      expect.soft(trips.at(-1)?.selection).toContain('stock / v2 · 题目 1 · m02')
      if (subset) {
        await expect.soft(limitation).toBeVisible()
        await expect.soft(confirm).toHaveCount(0)
      } else {
        expect.soft(trips.at(-1)?.preview).toBe('m02')
        await expect.soft(confirm).toBeEnabled()
      }
      if (lang === 'en') {
        if (viaLink) await page.goForward({ waitUntil: 'commit' })
        else await page.goBack({ waitUntil: 'commit' })
        await expect(page).toHaveURL(suite('stock', 'v2', 'en'))
      }
    }
    await info.attach('return-language-history', {
      body: JSON.stringify({ returnBy, subset, origin, first, returned, trips, requests, responses }),
      contentType: 'application/json',
    })
    expect(requests.filter(request => request.method !== 'GET')).toEqual([])
  })
}

test('五版 P04 语言往返后显式改选只带入新题', async ({ page }) => {
  await login(page)
  const { alternate } = JSON.parse(await readFile(fixturePath!, 'utf8'))
  await page.goto(suite('stock', 'v2'))
  await carryStockCase(page)
  const first = await activeCarryEntry(page)
  await page.getByRole('link', { name: '返回评测集' }).click()
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await page.getByRole('button', { name: '切换中文' }).click()
  await page.getByRole('checkbox', { name: '选择 m02' }).uncheck()
  await page.getByRole('checkbox', { name: '选择 m03' }).check()
  const picker = await setTransfer(page, alternate, 1)
  await picker.getByRole('link', { name: '带入新建评测' }).click()
  await expect(page.getByLabel('选择试跑题目')).toHaveValue('m03')
  expect((await activeCarryEntry(page)).transferKey).not.toBe(first.transferKey)
  await page.goBack({ waitUntil: 'commit' })
  await expect(page.getByRole('checkbox', { name: '选择 m03' })).toBeChecked()
  await page.goBack({ waitUntil: 'commit' })
  expect(await activeCarryEntry(page)).toEqual(first)
  await expect(page.getByText('此选择已不可用，请返回评测集重新选择。')).toBeVisible()
  await expect(page.getByLabel('选择试跑题目')).toHaveCount(0)
})

test('返修多判据 分别显示必过、诊断、预期值及绑定页，旧题兼容', async ({ page }, info) => {
  await login(page)
  await page.goto(suite('evidence', 'repair'))
  const detail = page.locator('.test-sets-question')
  const criterion = (id: string) => detail.getByRole('listitem').filter({ has: page.getByText(id, { exact: true }) })
  await expect(criterion('amount')).toContainText('必过')
  await expect(criterion('amount')).toContainText('应答 12 件')
  await expect(criterion('diagnostic-value')).toContainText('仅诊断')
  await expect(criterion('diagnostic-value')).toContainText('应答 5 件')
  const available = criterion('cite-available')
  await expect(available).toContainText('warehouse-ledger / frozen-1 · 第 3 页')
  await expect(available.locator('blockquote')).toHaveText('合成原文第 3 页：可售库存为 12 件。')
  const restricted = criterion('cite-held')
  await expect(restricted).toContainText('warehouse-ledger / frozen-1 · 第 9 页')
  await expect(restricted.locator('blockquote')).toHaveText('合成原文第 9 页：预留库存为 5 件。')
  await expect(restricted).not.toContainText('可售库存为 12 件')
  await snap(page, info, 'criteria-zh-1440')
  await page.goto(suite('stock', 'v2'))
  await expect(detail.getByText('20件', { exact: true })).toBeVisible()
  await expect(detail.locator('figcaption')).toContainText('stock-ledger / v2 · 第 2 页')
})

test('返修相邻 长表切回恢复原题焦点与横纵滚动', async ({ page }, info) => {
  await login(page)
  await page.setViewportSize({ width: 360, height: 780 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(suite('evidence', 'repair'))
  const manage = page.getByRole('button', { name: '表格管理' })
  await manage.click()
  const region = page.getByRole('region', { name: '题目表格' })
  const original = region.getByRole('button', { name: '核对 long-6' })
  await original.scrollIntoViewIfNeeded()
  await original.focus()
  const position = () => region.evaluate(node => [node.scrollLeft, window.scrollY])
  const before = await position()
  expect(before[0]).toBeGreaterThan(0)
  expect(before[1]).toBeGreaterThan(0)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('group', { name: '题目目录' }).getByRole('button', { name: /long-6/ })).toBeFocused()
  await manage.click()
  await expect(original).toBeFocused()
  await expect.poll(position).toEqual(before)
  await info.attach('restored-long-table', { body: JSON.stringify({ before, after: await position() }),
    contentType: 'application/json' })
})

for (const language of ['zh', 'en']) {
  for (const width of [1440, 360]) {
    test(`返修草稿 ${language} ${width} 居中、内距、长文滚动、Esc 返焦`, async ({ page }, info) => {
      const en = language === 'en'
      await login(page)
      await page.setViewportSize({ width, height: width === 360 ? 780 : 900 })
      await page.goto(suite('evidence', 'repair', language))
      await page.getByRole('button', { name: en ? 'Manage cases' : '表格管理' }).click()
      await page.getByRole('checkbox', { name: en ? 'Select all matches' : '全选搜索结果' }).check()
      await page.getByRole('button', { name: en ? 'Copy to draft' : '复制到草稿' }).click()
      const display = page.getByRole('button', { name: /^(本地草稿|Local draft) · [1-9]/ })
      await display.focus()
      await page.keyboard.press('Enter')
      const dialog = page.getByRole('dialog', { name: en ? 'Local draft' : '本地草稿' })
      await expect(dialog).toBeVisible()
      const geometry = await dialog.evaluate(element => {
        const { x, y, width, height } = element.getBoundingClientRect()
        const body = element.querySelector('p')!.getBoundingClientRect()
        return {
          x, y, width, height, viewportWidth: innerWidth, viewportHeight: innerHeight,
          padding: body.left - x, scrollRange: element.scrollHeight - element.clientHeight,
          overflow: element.scrollWidth - element.clientWidth,
        }
      })
      expect(geometry.x).toBeGreaterThan(0)
      expect(Math.abs(geometry.x + geometry.width / 2 - width / 2)).toBeLessThanOrEqual(8)
      expect(Math.abs(geometry.y + geometry.height / 2 - geometry.viewportHeight / 2)).toBeLessThanOrEqual(8)
      expect(geometry.padding).toBeGreaterThanOrEqual(12)
      expect(geometry.scrollRange).toBeGreaterThan(0)
      expect(geometry.overflow).toBe(0)
      await page.screenshot({ path: info.outputPath(`draft-${language}-${width}.png`), animations: 'disabled' })
      await dialog.evaluate(element => { element.scrollTop = element.scrollHeight })
      await expect.poll(() => dialog.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
      await page.screenshot({ path: info.outputPath(`draft-scrolled-${language}-${width}.png`), animations: 'disabled' })
      await page.keyboard.press('Escape')
      await expect(display).toBeFocused()
      await info.attach('draft-geometry', { body: JSON.stringify(geometry), contentType: 'application/json' })
    })
  }
}

