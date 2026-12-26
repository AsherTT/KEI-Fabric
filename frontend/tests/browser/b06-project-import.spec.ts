import { expect, test, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

// 项目编号以隔离库种子为准，环境变量可覆盖。
let project = process.env.B06_E2E_PROJECT ?? 'b06-entry03'
const apiBase = () => '/api/v1/projects/' + project
const connection = /\/versions\/[^/]+\/connection$/
const seedPath = process.env.B06_E2E_SEED
const shots = process.env.B06_E2E_SHOTS ?? ''
// 账号优先取隔离库种子（各入口独立），环境变量可覆盖。
const owner = {
  account: process.env.B06_E2E_OWNER_ACCOUNT ?? 'b06-owner@kei-fabric.local',
  password: process.env.B06_E2E_OWNER_PASSWORD ?? 'B06Entry03-2026',
}
const reader = {
  account: process.env.B06_E2E_READER_ACCOUNT ?? 'b06-reader@example.test',
  password: process.env.B06_E2E_READER_PASSWORD ?? 'QuietLab-2026',
}

const newPath = () => '/portal/projects/' + project + '/evaluations/new?mode=import&lang='
const seed = seedPath
  ? (JSON.parse(await (await import('node:fs/promises')).readFile(seedPath, 'utf8')) as {
      assessment_id: string
      manifest_sha256: string
      plan_build_sha256: string
      alternate_assessment_id?: string
      project?: string
      empty_project?: string
      owner_account?: string
      owner_password?: string
      reader_email?: string
      reader_password?: string
    })
  : null
if (seed?.project) project = seed.project
if (seed?.owner_account) owner.account = seed.owner_account
if (seed?.owner_password) owner.password = seed.owner_password
if (seed?.reader_email) reader.account = seed.reader_email
if (seed?.reader_password) reader.password = seed.reader_password

const SAMPLE_TEXT = JSON.stringify(
  {
    run_id: 'b06-complete',
    source: 'synthetic',
    collector: 'b06-fixture',
    coverage: 'complete',
    status: 'completed',
    framework_capture: {
      framework: 'langgraph',
      version: 'fixture-1',
      capture_method: 'b06-fixture',
      source_ref: 'b06-finance-events',
      build_sha256: '2'.repeat(64),
      attempts: [{ id: 'attempt-1', status: 'completed', coverage: 'complete' }],
    },
    steps: [
      { kind: 'node', id: 'root', status: 'completed', trace: { attempt_id: 'attempt-1', node_id: 'workflow' } },
      {
        kind: 'retrieval',
        id: 'recall',
        parent_id: 'root',
        status: 'completed',
        trace: { attempt_id: 'attempt-1', node_id: 'search' },
        retrieved: [{ source_id: 'sample', source_version_id: 'first', chunk_id: 'p2-income', chunk_version_id: 'c1' }],
      },
      {
        kind: 'rerank',
        id: 'rank',
        parent_id: 'root',
        status: 'completed',
        trace: { attempt_id: 'attempt-1', node_id: 'rank', depends_on: ['recall'] },
        reranked: [{ source_id: 'sample', source_version_id: 'first', chunk_id: 'p2-income', chunk_version_id: 'c1', rank: 1 }],
      },
      {
        kind: 'tool',
        id: 'read',
        parent_id: 'root',
        status: 'completed',
        tool_name: 'b06-fixture-reader',
        receipt_ref: 'b06-fixture-receipt',
        trace: { attempt_id: 'attempt-1', node_id: 'read' },
        output_summary: '合成资料已读',
      },
      {
        kind: 'model',
        id: 'reply',
        parent_id: 'root',
        status: 'completed',
        model_name: 'b06-example-model',
        output_summary: '120 万元',
        trace: { attempt_id: 'attempt-1', node_id: 'answer', depends_on: ['rank', 'read'] },
        context: [{ source_id: 'sample', source_version_id: 'first', chunk_id: 'p2-income', chunk_version_id: 'c1' }],
      },
    ],
    annotations: {
      source_ref: 'b06-finance-answer',
      schema_version: '1',
      answer: { text: '120 万元', step_id: 'reply', citation: { source_id: 'sample', version_id: 'first', page: 2 } },
      material_steps: { retrieval: 'recall', rerank: 'rank', model: 'reply' },
      access: [{ step_id: 'read', action: 'read', decision: 'allowed' }],
    },
  },
  null,
  2,
)

async function shot(page: Page, name: string, fullPage = false) {
  if (!shots) return
  await mkdir(shots, { recursive: true })
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: resolve(shots, name + '.png'), fullPage })
}

async function signIn(page: Page, account: string, password: string) {
  await page.goto('/login?lang=zh')
  await page.getByLabel('工作邮箱或本地账号').fill(account)
  await page.getByLabel('密码', { exact: true }).fill(password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForURL(/\/portal/)
}

async function noOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
}

function saveButton(page: Page) {
  return page.getByRole('button', { name: '保存到项目', exact: true })
}

function confirmation(page: Page) {
  return page.getByRole('checkbox', { name: /我已获得导入授权/ })
}

async function openProjectImport(page: Page, runId?: string) {
  await signIn(page, owner.account, owner.password)
  await page.goto(newPath() + 'zh')
  await page.getByRole('button', { name: '导入项目' }).click()
  await expect(page.getByLabel('目标冻结计划')).toBeVisible()
  if (runId) await page.getByLabel('粘贴已脱敏的运行记录 JSON').fill(SAMPLE_TEXT.replace('b06-complete', runId))
}

async function readRows(page: Page) {
  const response = await page.request.get(`${apiBase()}/run-records?assessment_id=${seed?.assessment_id}`)
  expect(response.ok()).toBe(true)
  return response.json()
}

async function isolatedImportFixture(action: string, runId: string, role?: string) {
  const { stdout } = await promisify(execFile)(process.env.KEI_TEST_SETS_PYTHON!, [
    '-X', 'utf8', '-B', resolve(dirname(process.env.KEI_TEST_SETS_SEED!), 'qa-role.py'),
    action, runId, ...(role ? [role] : []),
  ], { windowsHide: true })
  return JSON.parse(stdout)
}

async function holdReadonlyDetail(page: Page, id: string, readEvents: { stage: string; role?: string; status?: number; writes?: number }[]) {
  await page.route('**' + apiBase(), async route => {
    const before = await isolatedImportFixture('inspect', id)
    await isolatedImportFixture('set', id, 'readonly')
    let reply
    try {
      reply = await route.fetch({ maxRetries: 0 })
      readEvents.push({ stage: 'held project detail', role: (await reply.json()).member_role, status: reply.status() })
    } finally {
      const restored = await isolatedImportFixture('set', id, before.role)
      readEvents.push({ stage: 'restored before releasing reply', role: restored.role, writes: restored.rows.length })
    }
    await route.fulfill({ response: reply })
  }, { times: 1 })
}

async function rejectFirstConsentSave(page: Page) {
  const attempts: string[] = []
  let allowRecoveryWrite = false
  await page.route('**/run-records', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    attempts.push(route.request().url())
    if (attempts.length === 1) return route.fulfill({ status: 403, json: { code: 'FORBIDDEN_READONLY_ROLE' } })
    if (!allowRecoveryWrite || attempts.length > 2) return route.abort()
    await route.continue()
  })
  await confirmation(page).check()
  await saveButton(page).click()
  await expect(page.getByText('项目写权限已失效，未保存。')).toBeVisible()
  return { attempts, allowRecovery: () => { allowRecoveryWrite = true } }
}

test.describe('B06 方案 A 项目导入', () => {
  // 需要隔离数据库（含已冻结计划与两个成员账号）与截图目录；缺少时整体跳过，不影响既有回归。
  test.skip(!seedPath || !shots, '需要隔离数据库种子与截图目录（B06_E2E_SEED / B06_E2E_SHOTS）')

  for (const lost of [false, true]) {
    test(`B07.06 负零 ${lost ? '真实丢回包找回' : '真实回执及重放'}`, async ({ page }, info) => {
      test.skip(!process.env.B07_EVAL_IMPORT_PROBE, 'Requires the dedicated import database fixture')
      const id = lost ? 'b07-t4-zero-lost' : 'b07-t4-zero-replay'
      await openProjectImport(page)
      const original = JSON.parse(SAMPLE_TEXT.replace('b06-complete', id))
      const tool = original.steps.find((step: { id: string }) => step.id === 'read')
      tool.parameters = { reading: 'RAW_NEGATIVE_ZERO' }
      tool.result = { change: 'RAW_NEGATIVE_ZERO' }
      const raw = JSON.stringify(original).replaceAll('"RAW_NEGATIVE_ZERO"', '-0')
      const inputTool = JSON.parse(raw).steps.find((step: { id: string }) => step.id === 'read')
      expect(Object.is(inputTool.parameters.reading, -0)).toBe(true)
      expect(Object.is(inputTool.result.change, -0)).toBe(true)
      const endpoint = apiBase() + '/assessments/' + seed!.assessment_id + '/scenarios/income/run-records'
      const before = await isolatedImportFixture('inspect', id)
      expect(before.rows).toEqual([])
      const requests: { sentValues: unknown[]; containsNegativeNumber: boolean }[] = []
      const receipts: { status: number; sha256: string; values: unknown[] }[] = []
      const readValues = (body: typeof original) => {
        const step = body.steps.find((entry: { id: string }) => entry.id === 'read')
        return [step.parameters.reading, step.result.change]
      }
      page.on('request', request => {
        if (request.method() !== 'POST' || !request.url().endsWith(endpoint)) return
        requests.push({ sentValues: readValues(request.postDataJSON()),
          containsNegativeNumber: /:\s*-0(?=[,}])/.test(request.postData() ?? '') })
      })
      await page.route('**' + endpoint, async route => {
        if (route.request().method() !== 'POST') return route.continue()
        const response = await route.fetch({ maxRetries: 0 })
        const result = await response.json()
        receipts.push({ status: response.status(), sha256: result.sha256, values: readValues(result.snapshot.evidence) })
        if (lost) await route.abort()
        else await route.fulfill({ response })
      })
      const stageRecord = async () => {
        await page.getByLabel('目标冻结计划').selectOption(seed!.assessment_id)
        await page.getByLabel('目标题目').selectOption('income')
        await page.getByLabel('粘贴已脱敏的运行记录 JSON').fill(raw)
        await confirmation(page).check()
        await saveButton(page).click()
      }
      let firstDigest: string | undefined
      try {
        await stageRecord()
        if (lost) {
          await expect(page.getByText('保存结果待核', { exact: true })).toBeVisible()
          expect(receipts[0]).toMatchObject({ status: 201, values: [0, 0] })
          await page.getByRole('button', { name: '核对原记录', exact: true }).click()
        }
        await expect(page.locator('.p2-confirmed')).toContainText(id)
        firstDigest = receipts[0].sha256
        expect(firstDigest).toMatch(/^[a-f0-9]{64}$/)
        await expect(page.locator('.p2-confirmed')).toContainText(firstDigest)
        if (!lost) {
          await page.getByRole('button', { name: '导入另一条记录', exact: true }).click()
          await stageRecord()
          await expect(page.locator('.p2-confirmed')).toContainText(firstDigest)
        }
        const count = lost ? 1 : 2
        expect(requests).toEqual(Array.from({ length: count }, () => ({ sentValues: [0, 0], containsNegativeNumber: false })))
        expect(receipts).toEqual(Array.from({ length: count }, () => ({ status: 201, sha256: firstDigest, values: [0, 0] })))
        const rows = await readRows(page) as { run_id: string; sha256: string; binding: { assessment_id: string; case_id: string } }[]
        expect(rows.filter(row => row.run_id === id)).toEqual([expect.objectContaining({ sha256: firstDigest,
          binding: expect.objectContaining({ assessment_id: seed!.assessment_id, case_id: 'income' }) })])
        const response = await page.request.get(apiBase() + '/run-records/' + id)
        expect(response.status()).toBe(200)
        const detail = await response.json()
        expect(detail.sha256).toBe(firstDigest)
        expect(readValues(detail.snapshot.evidence)).toEqual([0, 0])
        expect((await isolatedImportFixture('inspect', id)).rows).toEqual([{ run_id: id, sha256: firstDigest }])
      } finally {
        const after = await isolatedImportFixture('inspect', id)
        await info.attach('negative-zero-transport-and-db', { contentType: 'application/json',
          body: JSON.stringify({ rawNumericTokens: raw.match(/:\s*-0(?=[,}])/g), parsedNegativeZero: [
            Object.is(inputTool.parameters.reading, -0), Object.is(inputTool.result.change, -0),
          ], before, after, lost, firstDigest, requests, receipts }) })
        await shot(page, lost ? 't4-zero-lost' : 't4-zero-replay')
      }
    })
  }

  test('B07.06 T1 实际只读详情在恢复写角色后仍作废原确认', async ({ page }, info) => {
    test.skip(!process.env.B07_EVAL_IMPORT_PROBE, 'Requires the dedicated import role fixture')
    const id = 'b07-t1-real-detail'
    await openProjectImport(page, id)
    const before = await isolatedImportFixture('inspect', id)
    expect(before.rows).toEqual([])
    expect(['admin', 'member']).toContain(before.role)
    const reads: { stage: string; role?: string; status?: number; writes?: number }[] = []
    const attempts: number[] = []
    page.on('response', response => {
      if (response.request().method() === 'POST' && response.url().endsWith('/run-records')) attempts.push(response.status())
    })
    await confirmation(page).check()
    await holdReadonlyDetail(page, id, reads)
    try {
      await saveButton(page).click()
      await expect(page.getByText('项目写权限已失效，未保存。')).toBeVisible()
      expect(reads[0]).toMatchObject({ role: 'readonly', status: 200 })
      expect(reads[1].role).toBe(before.role)
      await expect(confirmation(page)).not.toBeChecked()
      expect(attempts).toEqual([])
      expect((await isolatedImportFixture('inspect', id)).rows).toEqual([])
      await page.getByRole('button', { name: '重新核对权限', exact: true }).click()
      await expect(confirmation(page)).toBeEnabled()
      expect(attempts).toEqual([])
      await expect(confirmation(page)).not.toBeChecked()
      await confirmation(page).check()
      await saveButton(page).click()
      await expect(page.locator('.p2-confirmed')).toContainText(id)
      expect(attempts).toEqual([201])
      expect((await isolatedImportFixture('inspect', id)).rows).toHaveLength(1)
    } finally {
      const after = await isolatedImportFixture('inspect', id)
      await info.attach('real-role-and-db', { contentType: 'application/json',
        body: JSON.stringify({ before, reads, attempts, after }) })
      await shot(page, 't1-' + info.status)
    }
  })

  test('B07.06 T1 未知结果重试遇只读详情，保留合法首写且零重试 POST', async ({ page }, info) => {
    test.skip(!process.env.B07_EVAL_IMPORT_PROBE, 'Requires the dedicated import role fixture')
    const id = 'b07-t1-previous-commit'
    await openProjectImport(page, id)
    let posts = 0
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/run-records')) posts++
    })
    let initialStatus = 0
    const endpoint = apiBase() + '/assessments/' + seed!.assessment_id + '/scenarios/income/run-records'
    await page.route('**' + endpoint, async route => {
      initialStatus = (await route.fetch({ maxRetries: 0 })).status()
      await route.abort()
    }, { times: 1 })
    await confirmation(page).check()
    await saveButton(page).click()
    await expect(page.getByText('保存结果待核', { exact: true })).toBeVisible()
    expect(initialStatus).toBe(201)
    expect(posts).toBe(1)
    const prior = await isolatedImportFixture('inspect', id)
    expect(prior.rows).toHaveLength(1)
    const reads: { stage: string; role?: string; status?: number; writes?: number }[] = []
    await holdReadonlyDetail(page, id, reads)
    await page.getByRole('button', { name: '重试保存', exact: true }).click()
    await expect(page.getByText('项目写权限已失效，未保存。')).toBeVisible()
    await expect(confirmation(page)).not.toBeChecked()
    expect(reads[0]).toMatchObject({ role: 'readonly', status: 200 })
    expect(reads[1]).toMatchObject({ role: prior.role, writes: 1 })
    expect(posts).toBe(1)
    const after = await isolatedImportFixture('inspect', id)
    expect(after.rows).toEqual(prior.rows)
    await info.attach('readonly-retry-and-prior-commit', { contentType: 'application/json',
      body: JSON.stringify({ initialStatus, prior, reads, posts, after }) })
  })

  for (const field of ['parameters', 'result'] as const) {
    test(`B07.06 T2 ${field} 原始观测时间字面值不同不能找回`, async ({ page }, info) => {
      test.skip(!process.env.B07_EVAL_IMPORT_PROBE, 'Requires the dedicated import record fixture')
      const id = 'b07-t2-' + field
      await openProjectImport(page)
      const a = JSON.parse(SAMPLE_TEXT.replace('b06-complete', id))
      const key = field === 'parameters' ? 'started_at' : 'ended_at'
      const tool = a.steps.find((item: { id: string }) => item.id === 'read')
      tool[field] = { [key]: '2026-12-04T12:00:00+08:00' }
      const b = structuredClone(a)
      b.steps.find((item: { id: string }) => item.id === 'read')[field][key] = '2026-12-04T04:00:00Z'
      const routePath = apiBase() + '/assessments/' + seed!.assessment_id + '/scenarios/income/run-records'
      const seeded = await page.request.post(routePath, { data: a })
      expect(seeded.status()).toBe(201)
      const digest = (await seeded.json()).sha256
      const before = await isolatedImportFixture('inspect', id)
      expect(before.rows).toEqual([{ run_id: id, sha256: digest }])
      const statuses: number[] = []
      let directConflictStatus: number | undefined
      await page.route('**' + routePath, async route => {
        if (route.request().method() !== 'POST') return route.continue()
        const response = await route.fetch({ maxRetries: 0 })
        statuses.push(response.status())
        await route.abort()
      })
      try {
        await page.getByLabel('粘贴已脱敏的运行记录 JSON').fill(JSON.stringify(b))
        await confirmation(page).check()
        await saveButton(page).click()
        await expect(page.getByText('保存结果待核', { exact: true })).toBeVisible()
        expect(statuses).toEqual([409])
        await page.getByRole('button', { name: '核对原记录', exact: true }).click()
        await expect(page.getByText('同编号的项目记录与本次内容不符。')).toBeVisible()
        await expect(page.getByText(/可能已保存。/)).toHaveCount(0)
        await expect(page.getByRole('button', { name: '重试保存', exact: true })).toHaveCount(0)
        await expect(saveButton(page)).toBeDisabled()
        await page.getByRole('button', { name: '查看项目运行记录', exact: true }).click()
        await expect(page.getByRole('region', { name: '项目运行记录', exact: true })).toBeFocused()
        await shot(page, 't4-conflict-zh-' + field)
        await page.locator('.workspace-locale').click()
        await expect(page.getByText('The saved record with this ID differs from your submission.')).toBeVisible()
        await expect(page.getByText(/The record may have been saved\./)).toHaveCount(0)
        await expect(page.getByRole('button', { name: 'Retry save', exact: true })).toHaveCount(0)
        await expect(page.getByRole('button', { name: 'Save to project', exact: true })).toBeDisabled()
        await page.getByRole('button', { name: 'View project run records', exact: true }).click()
        const records = page.getByRole('region', { name: 'Project run records', exact: true })
        await expect(records).toBeFocused()
        await records.getByRole('textbox', { name: 'Find by full record digest' }).fill(digest)
        await records.getByRole('button', { name: 'Open record · ' + id, exact: true }).click()
        await expect(records).toContainText(digest)
        await shot(page, 't4-conflict-en-' + field)
        await expect(page.locator('.p2-confirmed')).toHaveCount(0)
        const detail = await page.request.get(apiBase() + '/run-records/' + id)
        expect(detail.status()).toBe(200)
        const after = await detail.json()
        expect(after.sha256).toBe(digest)
        expect(after.snapshot.evidence.steps.find((item: { id: string }) => item.id === 'read')[field]).toEqual(tool[field])
        expect((await isolatedImportFixture('inspect', id)).rows).toEqual(before.rows)
        if (field === 'parameters') {
          await page.unroute('**' + routePath)
          await page.locator('.workspace-locale').click()
          const input = page.getByLabel('粘贴已脱敏的运行记录 JSON')
          if (!await input.isVisible()) await page.getByRole('button', { name: '更换记录', exact: true }).click()
          await input.fill(JSON.stringify({ ...b, final_output_summary: '另一份合成记录' }))
          await confirmation(page).check()
          const [reply] = await Promise.all([
            page.waitForResponse(response => response.url().endsWith(routePath) && response.request().method() === 'POST'),
            saveButton(page).click(),
          ])
          directConflictStatus = reply.status()
          expect(directConflictStatus).toBe(409)
          await expect(page.getByText('同编号的项目记录与本次内容不符。')).toBeVisible()
          await expect(saveButton(page)).toBeDisabled()
          expect((await isolatedImportFixture('inspect', id)).rows).toEqual(before.rows)
        }
      } finally {
        await info.attach('observed-text-and-db', { contentType: 'application/json', body: JSON.stringify({
          field, key, supplied: b.steps.find((item: { id: string }) => item.id === 'read')[field],
          existing: tool[field], seeded: seeded.status(), statuses, directConflictStatus, before, after: await isolatedImportFixture('inspect', id),
        }) })
        await shot(page, 't2-' + field + '-' + info.status)
      }
    })
  }

  test('B07.06 T1 冲突时保存及重核零写，旧详情缺角色时可重新确认', async ({ page }, info) => {
    test.skip(!process.env.B07_EVAL_IMPORT_PROBE, 'Requires the dedicated import role fixture')
    const id = 'b07-t1-controlled-roles'
    await openProjectImport(page, id)
    let evidence: 'role-conflict' | 'write-conflict' | 'legacy' = 'role-conflict'
    const stages: { mode: string; projectRole?: string; actualRole?: string; canWrite?: boolean }[] = []
    const posts: number[] = []
    page.on('response', reply => {
      if (reply.request().method() === 'POST' && reply.url().endsWith('/run-records')) posts.push(reply.status())
    })
    await confirmation(page).check()
    await page.route('**' + apiBase(), async route => {
      const response = await route.fetch()
      const detail = await response.json()
      if (evidence === 'role-conflict') detail.member_role = detail.member_role === 'admin' ? 'member' : 'admin'
      if (evidence === 'legacy') delete detail.member_role
      stages.push({ mode: evidence, projectRole: detail.member_role })
      await route.fulfill({ response, json: detail })
    })
    await page.route(connection, async route => {
      const response = await route.fetch()
      const data = await response.json()
      if (evidence === 'write-conflict') data.access.can_write = false
      stages.push({ mode: evidence, actualRole: data.access.role, canWrite: data.access.can_write })
      await route.fulfill({ response, json: data })
    })
    await saveButton(page).click()
    await expect(page.getByText('项目写权限核对失败，未保存。')).toBeVisible()
    await expect(confirmation(page)).not.toBeChecked()
    expect(posts).toEqual([])
    expect((await isolatedImportFixture('inspect', id)).rows).toEqual([])
    const recheck = page.getByRole('button', { name: '重新核对权限', exact: true })
    evidence = 'write-conflict'
    await recheck.click()
    await expect(page.getByText('项目写权限核对失败，未保存。')).toBeVisible()
    await expect(confirmation(page)).toBeDisabled()
    expect(posts).toEqual([])
    evidence = 'legacy'
    await recheck.click()
    await expect(confirmation(page)).toBeEnabled()
    await expect(confirmation(page)).not.toBeChecked()
    expect(posts).toEqual([])
    await confirmation(page).check()
    await saveButton(page).click()
    await expect(page.locator('.p2-confirmed')).toContainText(id)
    expect(posts).toEqual([201])
    const after = await isolatedImportFixture('inspect', id)
    expect(after.rows).toHaveLength(1)
    await info.attach('controlled-authority-and-db', { contentType: 'application/json', body: JSON.stringify({ stages, posts, after }) })
  })

  test('B07.06 T2 结构时间等价的真实幂等重放丢回包后可找回', async ({ page }, info) => {
    test.skip(!process.env.B07_EVAL_IMPORT_PROBE, 'Requires the dedicated import record fixture')
    const id = 'b07-t2-structured-time'
    await openProjectImport(page)
    const original = { ...JSON.parse(SAMPLE_TEXT.replace('b06-complete', id)), started_at: '2026-12-04T12:00:00+08:00' }
    const endpoint = apiBase() + '/assessments/' + seed!.assessment_id + '/scenarios/income/run-records'
    const seeded = await page.request.post(endpoint, { data: original })
    expect(seeded.status()).toBe(201)
    const before = await isolatedImportFixture('inspect', id)
    const replies: { status: number; digest?: string }[] = []
    await page.route('**' + endpoint, async route => {
      if (route.request().method() !== 'POST') return route.continue()
      const reply = await route.fetch({ maxRetries: 0 })
      const body = await reply.json()
      replies.push({ status: reply.status(), digest: body.sha256 })
      await route.abort()
    })
    await page.getByLabel('粘贴已脱敏的运行记录 JSON').fill(JSON.stringify({ ...original, started_at: '2026-12-04T04:00:00Z' }))
    await confirmation(page).check()
    await saveButton(page).click()
    await expect(page.getByText('保存结果待核', { exact: true })).toBeVisible()
    expect(replies).toEqual([{ status: 201, digest: before.rows[0].sha256 }])
    await page.getByRole('button', { name: '核对原记录', exact: true }).click()
    await expect(page.locator('.p2-confirmed')).toContainText(id)
    const after = await isolatedImportFixture('inspect', id)
    expect(after.rows).toEqual(before.rows)
    await info.attach('structured-time-replay-and-db', { contentType: 'application/json', body: JSON.stringify({ replies, before, after }) })
  })

  test('桌面：登录成员填入示例→勾选→保存→回读四字段', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signIn(page, owner.account, owner.password)

    await page.goto(newPath() + 'zh')
    await expect(page.getByRole('heading', { name: '新建评测', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '仅本地检查' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: '导入并本地检查' })).toBeVisible()
    await shot(page, 'desktop-01-local-destination-default')

    await page.getByRole('button', { name: '导入项目' }).click()
    await expect(page.getByLabel('目标冻结计划')).toBeVisible()
    await expect(page.getByLabel('目标冻结计划')).toContainText('本地财务题本 v1 · B06 导入验证项目')
    await expect(page.getByText('导入声明').first()).toBeVisible()
    await expect(page.getByText('非真实执行 · 不调用助手 · 不计费')).toBeVisible()
    const save = page.getByRole('button', { name: '保存到项目' })
    await expect(save).toBeDisabled()
    await shot(page, 'desktop-02-project-empty')

    await page.getByRole('button', { name: '填入完整示例' }).click()
    await expect(page.getByLabel('粘贴已脱敏的运行记录 JSON')).toHaveCount(0)
    await expect(page.getByText('b06-complete').first()).toBeVisible()
    await expect(page.getByText('与计划一致').first()).toBeVisible()
    await expect(page.getByText('实收 5 步').first()).toBeVisible()
    await expect(save).toBeDisabled()
    await shot(page, 'desktop-03-sample-loaded')

    const consent = page.getByRole('checkbox', { name: '我已获得导入授权，并已在来源侧脱敏' })
    await consent.check()
    await expect(save).toBeEnabled()
    const attempts: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/run-records')) attempts.push(request.url())
    })
    await save.evaluate((button) => { const control = button as HTMLButtonElement; control.click(); control.click() })

    await expect(page.getByText('已保存到项目').first()).toBeVisible()
    expect(attempts).toHaveLength(1)
    const list = page.getByRole('region', { name: '项目运行记录' })
    await expect(list.getByText('b06-complete').first()).toBeVisible()
    await expect(list.getByText('导入声明').first()).toBeVisible()
    await expect(list.getByText('有可判答复').first()).toBeVisible()
    await expect(list.getByText('构建一致').first()).toBeVisible()
    await shot(page, 'desktop-04-saved-readback')

    const rows = await page.request.get(apiBase() + '/run-records?assessment_id=' + seed?.assessment_id + '&case_id=income')
    const json = (await rows.json()) as { run_id: string; origin: string; step_count: number; has_recorded_answer: boolean; build_match: boolean | null }[]
    expect(json.find((row) => row.run_id === 'b06-complete')).toMatchObject({
      origin: 'import_declaration',
      step_count: 5,
      has_recorded_answer: true,
      build_match: true,
    })
    if (shots) {
      await writeFile(resolve(shots, 'server-readback.json'), JSON.stringify(json, null, 2) + '\n', 'utf8')
    }
  })

  test('桌面：空态、格式错与构建不符拦截', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signIn(page, owner.account, owner.password)
    await page.goto(newPath() + 'zh')
    await page.getByRole('button', { name: '导入项目' }).click()

    await page.getByLabel('粘贴已脱敏的运行记录 JSON').fill('{"run_id":')
    await expect(page.getByText('JSON 格式不完整，请检查引号与括号。')).toBeVisible()
    await expect(page.getByRole('button', { name: '保存到项目' })).toBeDisabled()
    await shot(page, 'desktop-05-invalid-json')

    const mismatch = SAMPLE_TEXT.replace('"b06-complete"', '"b06-complete-mismatch"').replace('2'.repeat(64), '3'.repeat(64))
    await page.getByLabel('粘贴已脱敏的运行记录 JSON').fill(mismatch)
    await expect(page.getByText('与计划不符').first()).toBeVisible()
    await expect(page.getByText('采集构建与所选冻结计划不符').first()).toBeVisible()
    await expect(page.getByRole('button', { name: '保存到项目' })).toBeDisabled()
    await expect(page.getByRole('checkbox', { name: '我已获得导入授权，并已在来源侧脱敏' })).toBeDisabled()
    await shot(page, 'desktop-06-build-mismatch-blocked')
  })

  test('桌面：503 失败保留输入并用原编号重试成功', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signIn(page, owner.account, owner.password)
    await page.goto(newPath() + 'zh')
    await page.getByRole('button', { name: '导入项目' }).click()

    const retryRunId = 'b06-retry-' + Date.now()
    await page.getByLabel('粘贴已脱敏的运行记录 JSON').fill(SAMPLE_TEXT.replace('"b06-complete"', JSON.stringify(retryRunId)))
    await page.getByRole('checkbox', { name: '我已获得导入授权，并已在来源侧脱敏' }).check()

    let failOnce = true
    await page.route('**/run-records', async (route) => {
      if (route.request().method() === 'POST' && failOnce) {
        failOnce = false
        await route.fulfill({ status: 503, json: { detail: '评测记录暂不可用' } })
        return
      }
      await route.continue()
    })

    await page.getByRole('button', { name: '保存到项目' }).click()
    await expect(page.getByText('保存结果待核', { exact: true })).toBeVisible()
    await expect(page.getByText('评测记录服务暂不可用，当前输入已保留。')).toBeVisible()
    await expect(page.getByLabel('粘贴已脱敏的运行记录 JSON')).toHaveValue(new RegExp(retryRunId))
    await expect(page.getByRole('checkbox', { name: '我已获得导入授权，并已在来源侧脱敏' })).toBeChecked()
    await shot(page, 'desktop-07-save-failed-input-preserved')

    await page.getByRole('button', { name: '重试保存' }).click()
    await expect(page.getByText('已保存到项目').first()).toBeVisible()
    await expect(page.getByRole('region', { name: '项目运行记录' }).getByText(retryRunId)).toBeVisible()
    await shot(page, 'desktop-08-retry-succeeded')
  })

  test('同摘要前缀不能找回，写入成功丢回包后按完整摘要与原内容对账', async ({ page }, info) => {
    const id = 'b07-committed-response-lost'
    await openProjectImport(page, id)
    await page.getByLabel('目标冻结计划').selectOption(seed!.assessment_id)
    await page.getByLabel('目标题目').selectOption('income')
    if (seed?.alternate_assessment_id) {
      await confirmation(page).check()
      await page.getByLabel('目标冻结计划').selectOption(seed.alternate_assessment_id)
      await expect(page.getByText('采集构建与所选冻结计划不符', { exact: false }).first()).toBeVisible()
      await expect(saveButton(page)).toBeDisabled()
      await page.getByLabel('目标冻结计划').selectOption(seed.assessment_id)
      await expect(confirmation(page)).not.toBeChecked()
    }
    await confirmation(page).check()
    let attempts = 0
    let committed: number | undefined
    let bound = false
    await page.route('**/run-records', async route => {
      if (route.request().method() !== 'POST') return route.continue()
      attempts++
      const headers = await route.request().allHeaders()
      bound = Boolean(headers['x-kei-expected-user'] && headers['x-kei-expected-auth-revision'])
      const reply = await route.fetch({ maxRetries: 0 })
      committed = reply.status()
      await route.abort()
    })
    await saveButton(page).click()
    await expect(page.getByText('保存结果待核', { exact: true })).toBeVisible()
    expect(committed).toBe(201)
    expect(bound).toBe(true)
    await page.getByRole('button', { name: '核对原记录', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: id })).toContainText('已保存到项目')
    const rows = await readRows(page) as { run_id: string; sha256: string; binding: { assessment_id: string; plan_sha256: string; case_id: string } }[]
    const matched = rows.filter(row => row.run_id === id)
    expect(matched).toHaveLength(1)
    const [row] = matched
    expect(row.binding).toMatchObject({ assessment_id: seed!.assessment_id, plan_sha256: seed!.manifest_sha256, case_id: 'income' })
    expect(attempts).toBe(1)

    await page.reload()
    await page.getByRole('button', { name: '导入项目' }).click()
    await page.getByLabel('目标冻结计划').selectOption(seed!.assessment_id)
    await page.getByLabel('目标题目').selectOption('income')
    const lookup = page.getByLabel('按完整记录摘要查找')
    await lookup.fill(row.sha256.slice(0, 12))
    await expect(page.getByText('未找到完全匹配的记录摘要。')).toBeVisible()
    await lookup.fill(row.sha256.slice(0, -1) + (row.sha256.endsWith('a') ? 'b' : 'a'))
    await expect(page.getByText('未找到完全匹配的记录摘要。')).toBeVisible()
    await lookup.fill(row.sha256)
    const detailRead = page.waitForResponse(response => response.url().endsWith(`/run-records/${id}`))
    await page.getByRole('button', { name: `查看记录 · ${id}`, exact: true }).click()
    expect((await detailRead).status()).toBe(200)
    await expect(page.locator('.p2-run-detail')).toContainText(row.sha256)
    await expect(page.locator('.p2-run-detail')).toContainText('120 万元')
    await page.screenshot({ path: info.outputPath('reopened-by-full-digest.png'), fullPage: true })
    await info.attach('committed-client-response-lost', { body: JSON.stringify({ committed, attempts, bound, row }), contentType: 'application/json' })
  })

  test('两位同项目可写账号切换时，迟到的重核允许不会发出导入', async ({ page, context }, info) => {
    test.skip(!process.env.B06_E2E_PEER_PASSWORD, '需要隔离的第二位可写成员')
    await openProjectImport(page, 'b07-retired-account')
    const before = await readRows(page)
    await confirmation(page).check()
    const attempts: string[] = []
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/run-records')) attempts.push(request.method())
    })
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    let deliverStatus!: (status: number) => void
    const fetched = new Promise<number>(resolve => { deliverStatus = resolve })
    await page.route(connection, async route => {
      const answer = await route.fetch()
      deliverStatus(answer.status())
      await held
      await route.fulfill({ response: answer }).catch(() => undefined)
    })
    await saveButton(page).click()
    expect(await fetched).toBe(200)
    const other = await context.newPage()
    try {
      await other.goto('/portal?lang=zh')
      await other.getByRole('button', { name: /账号菜单/ }).click()
      await other.getByRole('menuitem', { name: '退出登录' }).click()
      await expect(other.getByRole('link', { name: '登录', exact: true })).toBeVisible()
      await signIn(other, 'b06-peer-eval@example.test', process.env.B06_E2E_PEER_PASSWORD!)
      const permission = await other.request.get(`${apiBase()}/agents/runner/versions/v1/connection`)
      expect(permission.status()).toBe(200)
      expect((await permission.json()).access.can_write).toBe(true)
    } finally {
      release()
      await other.close()
    }
    await expect(page.getByRole('button', { name: /账号菜单.*第二位可写成员/ })).toBeVisible()
    await page.getByRole('button', { name: '导入项目' }).click()
    await expect(confirmation(page)).not.toBeChecked()
    await expect(saveButton(page)).toBeDisabled()
    expect(attempts).toEqual([])
    expect(await readRows(page)).toEqual(before)
    await info.attach('observed-account-change', { body: JSON.stringify({ posts: attempts.length, serverRowsChanged: false }), contentType: 'application/json' })
  })

  test('桌面：在途保存期间换题目或改输入，迟到的 201 不覆盖新状态也不清空输入', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signIn(page, owner.account, owner.password)
    await page.goto(newPath() + 'zh')
    await page.getByRole('button', { name: '导入项目' }).click()

    const raceRunId = 'b06-race-' + Date.now()
    await page.getByLabel('粘贴已脱敏的运行记录 JSON').fill(SAMPLE_TEXT.replace('"b06-complete"', JSON.stringify(raceRunId)))
    await page.getByRole('checkbox', { name: '我已获得导入授权，并已在来源侧脱敏' }).check()

    // 让 POST 迟到：在响应回来之前切换目标并改写输入。
    let release: (() => void) | undefined
    const gate = new Promise<void>((ready) => {
      release = ready
    })
    await page.route('**/run-records', async (route) => {
      if (route.request().method() === 'POST') {
        await gate
      }
      await route.continue()
    })

    await page.getByRole('button', { name: '保存到项目' }).click()
    await expect(page.getByText('正在保存…')).toBeVisible()

    // 在途期间改写输入：序号与目标快照都会变化，迟到响应必须被丢弃。
    await page.getByLabel('粘贴已脱敏的运行记录 JSON').fill(SAMPLE_TEXT.replace('"b06-complete"', '"b06-race-edited"'))
    await expect(page.getByRole('checkbox', { name: '我已获得导入授权，并已在来源侧脱敏' })).not.toBeChecked()
    release?.()

    await expect(page.getByText('已保存到项目').first()).toHaveCount(0)
    await expect(page.getByLabel('粘贴已脱敏的运行记录 JSON')).toHaveValue(new RegExp('b06-race-edited'))
    await expect(page.getByRole('button', { name: '保存到项目' })).toBeVisible()
    await shot(page, 'desktop-11-inflight-response-discarded')
  })

  test('桌面：403 后提示写权限失效，恢复权限后重新核对即可保存成功', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signIn(page, owner.account, owner.password)
    await page.goto(newPath() + 'zh')
    await page.getByRole('button', { name: '导入项目' }).click()

    const deniedRunId = 'b06-denied-' + Date.now()
    await page.getByLabel('粘贴已脱敏的运行记录 JSON').fill(SAMPLE_TEXT.replace('"b06-complete"', JSON.stringify(deniedRunId)))
    await page.getByRole('checkbox', { name: '我已获得导入授权，并已在来源侧脱敏' }).check()

    let denyOnce = true
    await page.route('**/run-records', async (route) => {
      if (route.request().method() === 'POST' && denyOnce) {
        denyOnce = false
        await route.fulfill({ status: 403, json: { detail: '当前项目成员角色为只读，无权执行写入操作', code: 'FORBIDDEN_READONLY_ROLE' } })
        return
      }
      await route.continue()
    })

    await page.getByRole('button', { name: '保存到项目' }).click()
    await expect(page.getByText('未保存').first()).toBeVisible()
    await expect(page.getByText('项目写权限已失效，未保存。')).toBeVisible()
    // 输入与原 run_id 全部保留，不清空上下文
    await expect(page.getByLabel('粘贴已脱敏的运行记录 JSON')).toHaveValue(new RegExp(deniedRunId))
    // 恢复权限只重读，原确认失效。
    const retry = page.getByRole('button', { name: '重新核对权限', exact: true })
    await expect(retry).toBeEnabled()
    await shot(page, 'desktop-12-write-denied')
    const buttonBounds = await retry.boundingBox()
    expect(buttonBounds && buttonBounds.y >= 0 && buttonBounds.y + buttonBounds.height <= 900).toBe(true)
    await retry.click()
    await expect(confirmation(page)).toBeEnabled()
    await expect(confirmation(page)).not.toBeChecked()
    await expect(saveButton(page)).toBeDisabled()
    await confirmation(page).check()
    await saveButton(page).click()
    await expect(page.getByText('已保存到项目').first()).toBeVisible()
    await page.getByRole('button', { name: '定位本次保存' }).click()
    await expect(page.getByRole('region', { name: '项目运行记录' }).getByText(deniedRunId)).toBeVisible()
    await shot(page, 'desktop-13-write-denied-recovered')
  })

  test('P1：换记录后只核权限，未经确认或构建不符均零写入', async ({ page }) => {
    await openProjectImport(page, 'b06-consent-original')
    const before = await readRows(page)
    const { attempts } = await rejectFirstConsentSave(page)
    const input = page.getByLabel('粘贴已脱敏的运行记录 JSON')
    await input.fill(SAMPLE_TEXT.replace('b06-complete', 'b06-consent-replacement'))
    await expect(confirmation(page)).not.toBeChecked()
    await expect(confirmation(page)).toBeDisabled()
    const checked = page.waitForResponse((response) => connection.test(response.url()) && response.ok())
    await page.getByRole('button', { name: '重新核对权限', exact: true }).click()
    await checked
    await expect(saveButton(page)).toBeDisabled()
    await input.fill(SAMPLE_TEXT.replace('b06-complete', 'b06-bad-build').replace('2'.repeat(64), '3'.repeat(64)))
    await expect(saveButton(page)).toBeDisabled()
    await expect(confirmation(page)).toBeDisabled()
    expect(attempts).toHaveLength(1)
    expect(await readRows(page)).toEqual(before)
  })

  test('P1：原有可写缓存遇 503 时零新增写入，成功重核后只保存一次', async ({ page }) => {
    const id = 'b06-cached-recovery'
    await openProjectImport(page, id)
    const before = await readRows(page)
    const { attempts, allowRecovery } = await rejectFirstConsentSave(page)
    const unavailable = page.waitForResponse((response) => connection.test(response.url()) && response.status() === 503)
    await page.route(connection, (route) => route.fulfill({ status: 503, json: { detail: 'Fixture unavailable' } }))
    const retry = page.getByRole('button', { name: '重新核对权限', exact: true })
    await retry.click()
    await unavailable
    await expect(page.getByText('项目写权限核对失败，未保存。')).toBeVisible()
    expect(attempts).toHaveLength(1)
    expect(await readRows(page)).toEqual(before)
    await page.unroute(connection)
    allowRecovery()
    await retry.click()
    await expect(confirmation(page)).toBeEnabled()
    await expect(confirmation(page)).not.toBeChecked()
    expect(attempts).toHaveLength(1)
    await confirmation(page).check()
    await saveButton(page).click()
    await expect(page.getByText('已保存到项目').first()).toBeVisible()
    expect(attempts).toHaveLength(2)
    const recovered = (await readRows(page)).find((row: { run_id: string }) => row.run_id === id)
    expect(recovered).toMatchObject({
      origin: 'import_declaration', step_count: 5, has_recorded_answer: true, build_match: true,
    })
    console.log(JSON.stringify({ check: '503-recovery', attempts: attempts.length, recovered }))
  })

  for (const change of ['target', 'pending-confirmation'] as const) {
    test(`P1：权限重核期间 ${change} 零新增写入`, async ({ page }) => {
      await openProjectImport(page, 'b06-recheck-' + change)
      const before = await readRows(page)
      const { attempts } = await rejectFirstConsentSave(page)
      let finish!: () => void
      const pause = new Promise<void>((resolve) => { finish = resolve })
      await page.route(connection, async (route) => { await pause; await route.continue() })
      const requested = page.waitForRequest((request) => connection.test(request.url()))
      await page.getByRole('button', { name: '重新核对权限', exact: true }).click()
      await requested
      if (change === 'target') {
        await page.getByLabel('目标题目').selectOption('profit')
        await page.getByLabel('目标题目').selectOption('income')
      } else {
        await expect(confirmation(page)).toBeDisabled()
      }
      finish()
      await expect(confirmation(page)).not.toBeChecked()
      await expect(saveButton(page)).toBeDisabled()
      expect(attempts).toHaveLength(1)
      expect(await readRows(page)).toEqual(before)
    })
  }

  test('初次权限读取失败时仍可独立重核，不写入未经确认的草稿', async ({ page }) => {
    await page.route(connection, (route) => route.fulfill({ status: 503, json: { detail: 'Fixture offline' } }))
    await openProjectImport(page, 'b06-initial-access')
    const before = await readRows(page)
    let attempts = 0
    await page.route('**/run-records', (route) => {
      if (route.request().method() === 'POST') { attempts += 1; return route.abort() }
      return route.continue()
    })
    await expect(page.getByText('项目写权限核对失败，未保存。')).toBeVisible()
    await expect(saveButton(page)).toBeDisabled()
    await page.unroute(connection)
    const recovered = page.waitForResponse((response) => connection.test(response.url()) && response.ok())
    await page.getByRole('button', { name: '重新核对权限', exact: true }).click()
    await recovered
    await expect(confirmation(page)).toBeEnabled()
    await expect(confirmation(page)).not.toBeChecked()
    expect(attempts).toBe(0)
    expect(await readRows(page)).toEqual(before)
  })

  test('旧项目的迟到 403 不会重核新项目权限', async ({ page }) => {
    await openProjectImport(page, 'b06-old-project')
    const before = await readRows(page)
    const posted = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith('/run-records'))
    let respond!: () => void
    const pause = new Promise<void>((resolve) => { respond = resolve })
    await page.route('**/run-records', async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await pause
      await route.fulfill({ status: 403, json: { code: 'FORBIDDEN_READONLY_ROLE' } })
    })
    await confirmation(page).check()
    await saveButton(page).click()
    await posted
    const destination = seed!.empty_project!
    await page.getByRole('button', { name: /切换项目/ }).click()
    await page.getByRole('menuitem').filter({ has: page.getByText(destination, { exact: true }) }).click()
    const overview = new RegExp('/portal/projects/' + destination + '/overview(?:[?]|$)')
    await expect(page).toHaveURL(overview)
    await expect(page.locator('.workspace-overview h1')).toBeVisible()
    let unwanted = 0
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/v1/projects') unwanted++
    })
    const delivered = page.waitForResponse((response) => response.request().method() === 'POST' && response.status() === 403)
    respond()
    await delivered
    await expect(page).toHaveURL(overview)
    await expect(page.locator('.workspace-overview h1')).toBeVisible()
    expect(await readRows(page)).toEqual(before)
    expect(unwanted).toBe(0)
  })

  test('同项目旧 403 保留正在保存的新操作，后续保存仍需重核权限', async ({ page }) => {
    await openProjectImport(page, 'b06-earlier-submit')
    const pending = new Map<string, () => void>()
    const attempts: string[] = []
    await page.route('**/run-records', async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      const id = (route.request().postDataJSON() as { run_id: string }).run_id
      attempts.push(id)
      if (!['b06-earlier-submit', 'b06-current-submit'].includes(id) || attempts.length > 2) return route.abort()
      await new Promise<void>((resolve) => { pending.set(id, resolve) })
      return id === 'b06-earlier-submit'
        ? route.fulfill({ status: 403, json: { code: 'FORBIDDEN_READONLY_ROLE' } })
        : route.continue()
    })
    await confirmation(page).check()
    await saveButton(page).click()
    await expect.poll(() => pending.has('b06-earlier-submit')).toBe(true)
    await page.getByLabel('粘贴已脱敏的运行记录 JSON').fill(SAMPLE_TEXT.replace('b06-complete', 'b06-current-submit'))
    await confirmation(page).check()
    await saveButton(page).click()
    await expect.poll(() => pending.has('b06-current-submit')).toBe(true)
    pending.get('b06-earlier-submit')!()
    await expect(page.getByRole('button', { name: '正在保存…' })).toBeDisabled()
    pending.get('b06-current-submit')!()
    await expect(page.getByText('已保存到项目').first()).toBeVisible()
    expect(attempts).toEqual(['b06-earlier-submit', 'b06-current-submit'])
    await page.getByRole('button', { name: '导入另一条记录' }).click()
    await expect(saveButton(page)).toBeDisabled()
  })

  test('超限文件与粘贴均停在写入前，保留原文或已载入草稿', async ({ page }) => {
    await openProjectImport(page, 'b06-byte-limit')
    await confirmation(page).check()
    const input = page.getByLabel('粘贴已脱敏的运行记录 JSON')
    const source = await input.inputValue()
    const large = source + '　'.repeat(90_000)
    const before = await readRows(page)
    await page.locator('input[type="file"]').setInputFiles({ name: 'oversized.json', mimeType: 'application/json', buffer: Buffer.from(large) })
    await expect(input).toHaveValue(source)
    await expect(saveButton(page)).toBeDisabled()
    await expect(confirmation(page)).not.toBeChecked()
    await input.fill(large)
    await expect(page.getByText('记录超过 256 KiB UTF-8 上限。', { exact: true })).toBeVisible()
    await expect(saveButton(page)).toBeDisabled()
    expect((await input.inputValue()).length).toBe(large.length)
    expect(await readRows(page)).toEqual(before)
  })

  test('摘要优先与键盘：英文桌面、部分轨迹、字段来源、无项目及无计划', async ({ page }) => {
    await openProjectImport(page)
    await page.getByRole('button', { name: '填入完整示例' }).click()
    const change = page.getByRole('button', { name: '更换记录', exact: true })
    await change.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByLabel('粘贴已脱敏的运行记录 JSON')).toBeFocused()
    await page.getByLabel('粘贴已脱敏的运行记录 JSON').fill(JSON.stringify({
      run_id: 'b06-partial-preview', source: 'imported', coverage: 'partial', missing_step_ids: ['parent'],
      steps: [{ id: 'reply', kind: 'model', parent_id: 'parent' }],
    }))
    await expect(page.getByLabel('粘贴已脱敏的运行记录 JSON')).toBeFocused()
    await page.getByRole('button', { name: '收起 JSON' }).click()
    await expect(page.getByLabel('粘贴已脱敏的运行记录 JSON')).toHaveCount(0)
    await shot(page, 'desktop-partial')
    await page.getByText('查看步骤与字段来源', { exact: true }).click()
    await shot(page, 'desktop-partial-detail', true)
    await page.goto(newPath() + 'en')
    await page.getByRole('button', { name: 'Project', exact: true }).click()
    await page.getByRole('button', { name: 'Load full sample' }).click()
    await expect(page.getByRole('button', { name: 'Change record' })).toBeVisible()
    await shot(page, 'desktop-en')
    await page.goto('/portal/new?mode=import&lang=zh')
    await page.getByRole('button', { name: '导入项目' }).click()
    await expect(page.getByText(/请先从工作区选择一个项目/)).toBeVisible()
    await shot(page, 'desktop-no-project')
    await page.goto(`/portal/projects/${seed?.empty_project}/evaluations/new?mode=import&lang=zh`)
    await page.getByRole('button', { name: '导入项目' }).click()
    await expect(page.getByText(/当前项目暂无已冻结评测计划/)).toBeVisible()
    await shot(page, 'desktop-no-plan')
  })

  test('只读成员：保存停用并提示写权限', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signIn(page, reader.account, reader.password)
    await page.goto(newPath() + 'zh')
    await page.getByRole('button', { name: '导入项目' }).click()
    await expect(page.getByText('只读成员不能保存项目记录，需要项目写权限。')).toBeVisible()
    await page.getByRole('button', { name: '填入完整示例' }).click()
    await expect(page.getByRole('button', { name: '保存到项目' })).toBeDisabled()
    await expect(page.getByRole('checkbox', { name: '我已获得导入授权，并已在来源侧脱敏' })).toBeDisabled()
    await shot(page, 'desktop-09-readonly-blocked')
  })

  test('360px 中文与英文无横向溢出', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await signIn(page, owner.account, owner.password)

    await page.goto(newPath() + 'zh')
    await page.getByRole('button', { name: '导入项目' }).click()
    await page.getByRole('button', { name: '填入完整示例' }).click()
    expect(await noOverflow(page)).toBe(true)
    await shot(page, 'mobile-360-zh')

    await page.goto(newPath() + 'en')
    await page.getByRole('button', { name: 'Project' }).click()
    await page.getByRole('button', { name: 'Load full sample' }).click()
    await expect(page.getByText('Import declaration').first()).toBeVisible()
    expect(await noOverflow(page)).toBe(true)
    await shot(page, 'mobile-360-en')
  })

  test('切回仅本地检查仍正常', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signIn(page, owner.account, owner.password)
    await page.goto(newPath() + 'zh')
    await page.getByRole('button', { name: '导入项目' }).click()
    await page.getByRole('button', { name: '填入完整示例' }).click()
    await page.getByRole('button', { name: '仅本地检查' }).click()
    await expect(page.getByLabel(/单题 JSON/)).toHaveValue('')
    await page.getByRole('button', { name: '填入示例记录' }).click()
    await page.getByRole('button', { name: '导入并本地检查' }).click()
    await expect(page).toHaveURL(/\/portal\/check\/local-/)
    await expect(page.getByRole('heading', { name: '金额和出处均正确' })).toBeVisible()
    await shot(page, 'desktop-10-back-to-local-check')
  })
})
