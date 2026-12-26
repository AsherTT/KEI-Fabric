import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSampleImportRecord,
  consentSignature,
  describeFrozenPlan,
  describeImportTarget,
  describeRunSummary,
  isConsentValid,
  isRetryableBlocker,
  isStaleSaveResponse,
  matchesImportedRun,
  mismatchedBuildText,
  parseProjectImportRecord,
  planBuildSha256,
  planVersionTag,
  resolveBuildMatch,
  resolveSaveBlocker,
  sampleImportText,
  summarizeImportRecord,
  type ImportSaveSnapshot,
  type ProjectImportParseResult,
} from '../../src/features/portal/projectImport.ts'
import { parseImportedLocalRecord } from '../../src/features/portal/newEvaluation.ts'
import type { AssessmentRunSummary, FrozenAssessment, FrozenAssessmentRun } from '../../src/api/client'

const build = '2'.repeat(64)
const otherBuild = '3'.repeat(64)

test('导入回执按 JSON 数值对账，兼容负零且区分类型和值', () => {
  const plan = makePlan()
  const submitted = buildSampleImportRecord()
  const tool = submitted.steps.find(step => step.kind === 'tool')!
  tool.parameters = { amount: -0 }
  tool.result = { change: -0 }
  const received = structuredClone(submitted)
  const receivedTool = received.steps.find(step => step.kind === 'tool')!
  receivedTool.parameters = { amount: 0 }
  receivedTool.result = { change: 0 }
  const saved: FrozenAssessmentRun = {
    sha256: 'a'.repeat(64),
    snapshot: {
      binding: {
        project_id: plan.manifest.project_id, assessment_id: plan.manifest.id, case_id: 'income',
        agent_id: plan.manifest.version.agent_id, version_id: plan.manifest.version.id,
        environment_id: plan.manifest.environment.id, plan_sha256: plan.manifest_sha256,
      },
      evidence: { ...received, status: 'completed' },
    },
  }
  assert.ok(matchesImportedRun(saved, plan, 'income', submitted))
  for (const value of ['-0', '0', false, 1, -1, null]) {
    receivedTool.parameters = { amount: value }
    assert.equal(matchesImportedRun(saved, plan, 'income', submitted), false)
  }
  receivedTool.parameters = {}
  assert.equal(matchesImportedRun(saved, plan, 'income', submitted), false)
  receivedTool.parameters = { amount: 0 }
  receivedTool.result = { change: '0' }
  assert.equal(matchesImportedRun(saved, plan, 'income', submitted), false)
})

test('导入找回只归一化结构时间，原始观测键值精确核对', () => {
  const plan = makePlan()
  const submitted = buildSampleImportRecord()
  submitted.started_at = '2026-12-04T12:00:00+08:00'
  submitted.missing_step_ids = ['z-last', 'a-first']
  const tool = submitted.steps.find(step => step.kind === 'tool')!
  tool.parameters = { started_at: '2026-12-04T12:00:00+08:00', status: null }
  tool.result = { ended_at: '2026-12-04T12:00:00+08:00', depends_on: null }

  const received = structuredClone(submitted)
  received.started_at = '2026-12-04T04:00:00Z'
  received.missing_step_ids = ['a-first', 'z-last']
  received.final_output_summary = null
  const receivedTool = received.steps.find(step => step.kind === 'tool')!
  const run: FrozenAssessmentRun = {
    sha256: 'a'.repeat(64),
    snapshot: {
      binding: {
        project_id: plan.manifest.project_id, assessment_id: plan.manifest.id, case_id: 'income',
        agent_id: plan.manifest.version.agent_id, version_id: plan.manifest.version.id,
        environment_id: plan.manifest.environment.id, plan_sha256: plan.manifest_sha256,
      },
      evidence: { ...received, status: 'completed' },
    },
  }
  assert.ok(matchesImportedRun(run, plan, 'income', submitted))
  receivedTool.parameters = { ...tool.parameters, started_at: '2026-12-04T04:00:00Z' }
  assert.equal(matchesImportedRun(run, plan, 'income', submitted), false)
  receivedTool.parameters = { started_at: '2026-12-04T12:00:00+08:00' }
  assert.equal(matchesImportedRun(run, plan, 'income', submitted), false)
  receivedTool.parameters = { started_at: '2026-12-04T12:00:00+08:00', status: 'unknown' }
  assert.equal(matchesImportedRun(run, plan, 'income', submitted), false)
  receivedTool.parameters = { ...tool.parameters }
  receivedTool.result = { ...tool.result, ended_at: '2026-12-04T04:00:00Z' }
  assert.equal(matchesImportedRun(run, plan, 'income', submitted), false)
  receivedTool.result = { ended_at: '2026-12-04T12:00:00+08:00' }
  assert.equal(matchesImportedRun(run, plan, 'income', submitted), false)
})

function makePlan(buildSha256 = build): FrozenAssessment {
  return {
    manifest: {
      id: '00000000-0000-4000-8000-0000000000b6',
      project_id: 'b06-finance',
      goal: '根据给定摘录回答本期收入并标明出处',
      version: {
        id: 'v1',
        name: '财报助手 v1',
        agent_id: 'runner',
        environment_id: 'local-test',
        source_commit: '1'.repeat(40),
        build_sha256: buildSha256,
        mode: 'registration_only',
        model_ref: 'local:fixture',
        prompt_ref: 'local:fixture',
        tool_ref: 'local:fixture',
        source_ref: 'local:fixture',
      },
      environment: { id: 'local-test', name: '隔离本地测试' },
      suite_id: 'finance',
      suite_version_id: 'v1',
      suite_title: '本地财务题本',
      rule: { id: 'finance', version_id: 'first', criteria: [{ id: 'amount', condition: '金额与单位都一致' }] },
      scenarios: [
        {
          case: {
            id: 'income',
            input_text: '本期收入是多少？',
            expected: '120 万元',
            critical: true,
            criterion_id: 'amount',
            source: { source_id: 'sample', version_id: 'first', page: 2 },
          },
          checks: [
            { id: 'amount', condition: '金额和单位为 120 万元', required_evidence: '答案中的金额与单位' },
            {
              id: 'citation',
              condition: '标注 sample / first 第 2 页',
              required_evidence: '答案中的来源、版本和页码',
              source: { source_id: 'sample', version_id: 'first', page: 2 },
            },
          ],
        },
      ],
      sources: [
        { source_id: 'sample', version_id: 'first', page: 2, title: '隔离样本', text: '本期收入为 120 万元。', sha256: 'b'.repeat(64) },
        { source_id: 'sample', version_id: 'first', page: 3, title: '隔离样本附注', text: '本期支出为 30 万元。', sha256: 'c'.repeat(64) },
      ],
      access: { identity: '资料只读演示身份', allowed_data: '财务题本已发布摘录', allowed_actions: '只读摘录，业务写入 0 次' },
      budget: { max_external_calls: 0, max_cost_cents: 0, currency: 'CNY' },
    },
    manifest_sha256: 'a'.repeat(64),
  }
}

function makeRunSummary(overrides: Partial<AssessmentRunSummary> = {}): AssessmentRunSummary {
  return {
    binding: {
      project_id: 'b06-finance',
      assessment_id: '00000000-0000-4000-8000-0000000000b6',
      plan_sha256: 'a'.repeat(64),
      agent_id: 'runner',
      version_id: 'v1',
      environment_id: 'local-test',
      case_id: 'income',
    },
    run_id: 'b06-complete',
    source: 'synthetic',
    coverage: 'complete',
    status: 'completed',
    sha256: 'd'.repeat(64),
    origin: 'import_declaration',
    step_count: 5,
    has_recorded_answer: true,
    build_match: true,
    ...overrides,
  }
}

test('示例记录严格匹配导入契约：五步、完整覆盖、引用与构建声明齐全', () => {
  const text = sampleImportText()
  const parsed = parseProjectImportRecord(text)
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  const record = parsed.record
  assert.equal(record.run_id, 'b06-complete')
  assert.equal(record.source, 'synthetic')
  assert.equal(record.coverage, 'complete')
  assert.equal(record.steps.length, 5)
  assert.equal(record.framework_capture?.build_sha256, build)
  assert.equal(record.annotations?.answer?.citation?.page, 2)
  assert.equal(record.annotations?.material_steps?.model, 'reply')
  assert.deepEqual(record.missing_step_ids ?? [], [])
  // 样例可被重新序列化后无损解析，不依赖字段顺序
  assert.equal(parseProjectImportRecord(JSON.stringify(buildSampleImportRecord())).ok, true)
})

test('解析器对空输入、无效 JSON、非对象、未知字段与越界步骤一律失败关闭', () => {
  assert.deepEqual(parseProjectImportRecord(''), { ok: false, code: 'empty' })
  assert.deepEqual(parseProjectImportRecord('   \n '), { ok: false, code: 'empty' })
  assert.deepEqual(parseProjectImportRecord('{"run_id":'), { ok: false, code: 'invalid_json' })
  assert.deepEqual(parseProjectImportRecord('[]'), { ok: false, code: 'not_object' })
  assert.deepEqual(parseProjectImportRecord('"record"'), { ok: false, code: 'not_object' })

  const base = buildSampleImportRecord() as unknown as Record<string, unknown>
  const withField = { ...base, secret_hint: 'never' }
  assert.deepEqual(parseProjectImportRecord(JSON.stringify(withField)), {
    ok: false,
    code: 'unexpected_field',
    detail: 'secret_hint',
  })
  // 平台执行关联只能由服务端产生，记录自带时按禁止字段拒绝，不把导入伪装成平台试跑
  assert.deepEqual(parseProjectImportRecord(JSON.stringify({ ...base, execution: { batch_id: 'x' } })), {
    ok: false,
    code: 'forbidden_execution',
    detail: 'execution',
  })

  const longId = { ...base, run_id: 'a'.repeat(97) }
  assert.equal(parseProjectImportRecord(JSON.stringify(longId)).ok, false)
  const blankId = { ...base, run_id: ' ' }
  assert.deepEqual(parseProjectImportRecord(JSON.stringify(blankId)), { ok: false, code: 'invalid_run_id' })

  const badSource = { ...base, source: 'platform' }
  assert.deepEqual(parseProjectImportRecord(JSON.stringify(badSource)), { ok: false, code: 'invalid_source' })
  const badCoverage = { ...base, coverage: 'unknown' }
  assert.deepEqual(parseProjectImportRecord(JSON.stringify(badCoverage)), { ok: false, code: 'invalid_coverage' })
  const badStatus = { ...base, status: 'passed' }
  assert.deepEqual(parseProjectImportRecord(JSON.stringify(badStatus)), { ok: false, code: 'invalid_status' })
  const notSteps = { ...base, steps: 'root' }
  assert.deepEqual(parseProjectImportRecord(JSON.stringify(notSteps)), { ok: false, code: 'invalid_steps' })
  const badKind = { ...base, steps: [{ id: 'root', kind: 'agent', status: 'completed' }] }
  assert.deepEqual(parseProjectImportRecord(JSON.stringify(badKind)), {
    ok: false,
    code: 'invalid_step_kind',
    detail: 'agent',
  })
  const duplicate = {
    ...base,
    steps: [
      { id: 'root', kind: 'node', status: 'completed' },
      { id: 'root', kind: 'tool', status: 'completed' },
    ],
  }
  assert.deepEqual(parseProjectImportRecord(JSON.stringify(duplicate)), {
    ok: false,
    code: 'duplicate_step_id',
    detail: 'root',
  })
  const tooMany = {
    ...base,
    steps: Array.from({ length: 101 }, (_unused, index) => ({ id: 'step-' + index, kind: 'node', status: 'completed' })),
  }
  assert.deepEqual(parseProjectImportRecord(JSON.stringify(tooMany)), { ok: false, code: 'too_many_steps' })
  const badCapture = { ...base, framework_capture: { framework: 'unknown', attempts: [] } }
  assert.deepEqual(parseProjectImportRecord(JSON.stringify(badCapture)), { ok: false, code: 'invalid_framework_capture' })
  const badAnnotations = { ...base, annotations: { source_ref: 'x', schema_version: '2' } }
  assert.deepEqual(parseProjectImportRecord(JSON.stringify(badAnnotations)), { ok: false, code: 'invalid_annotations' })
  const badMissing = { ...base, missing_step_ids: [1] }
  assert.deepEqual(parseProjectImportRecord(JSON.stringify(badMissing)), { ok: false, code: 'invalid_missing_steps' })

  // 畸形时间：不是带时区的 ISO 时间，一律失败关闭
  assert.deepEqual(parseProjectImportRecord(JSON.stringify({ ...base, started_at: 'not-a-time' })), {
    ok: false,
    code: 'invalid_time',
    detail: 'started_at',
  })
  assert.deepEqual(parseProjectImportRecord(JSON.stringify({ ...base, ended_at: '2026-13-45T00:00:00Z' })), {
    ok: false,
    code: 'invalid_time',
    detail: 'ended_at',
  })
  assert.deepEqual(parseProjectImportRecord(JSON.stringify({ ...base, started_at: '2026-12-19T10:00:00' })), {
    ok: false,
    code: 'invalid_time',
    detail: 'started_at',
  })
  // 合法的带时区时间可以通过
  assert.equal(parseProjectImportRecord(JSON.stringify({ ...base, started_at: '2026-12-19T10:00:00+08:00' })).ok, true)

  // 畸形框架采集声明：缺字段、尝试项形状不对、摘要不是合法 digest
  assert.deepEqual(
    parseProjectImportRecord(JSON.stringify({ ...base, framework_capture: { framework: 'langgraph' } })),
    { ok: false, code: 'invalid_framework_capture' },
  )
  assert.deepEqual(
    parseProjectImportRecord(
      JSON.stringify({
        ...base,
        framework_capture: {
          framework: 'langgraph',
          version: 'fixture-1',
          capture_method: 'b06-fixture',
          source_ref: 'b06-finance-events',
          attempts: [{}],
        },
      }),
    ),
    { ok: false, code: 'invalid_framework_capture' },
  )
  assert.deepEqual(
    parseProjectImportRecord(
      JSON.stringify({
        ...base,
        framework_capture: {
          framework: 'langgraph',
          version: 'fixture-1',
          capture_method: 'b06-fixture',
          source_ref: 'b06-finance-events',
          build_sha256: 'not-a-digest',
          attempts: [{ id: 'attempt-1', status: 'completed', coverage: 'complete' }],
        },
      }),
    ),
    { ok: false, code: 'invalid_framework_capture' },
  )

  // 畸形标注：答复引用、材料链与访问记录形状不符
  assert.deepEqual(
    parseProjectImportRecord(
      JSON.stringify({
        ...base,
        annotations: { source_ref: 'b06-finance-answer', schema_version: '1', answer: { text: '120 万元', step_id: 'reply', citation: { source_id: 'Sample', version_id: 'first', page: 2 } } },
      }),
    ),
    { ok: false, code: 'invalid_annotations' },
  )
  assert.deepEqual(
    parseProjectImportRecord(
      JSON.stringify({
        ...base,
        annotations: { source_ref: 'b06-finance-answer', schema_version: '1', material_steps: { retrieval: 'recall', rerank: 'rank' } },
      }),
    ),
    { ok: false, code: 'invalid_annotations' },
  )

  // 步骤状态与轨迹也须合法
  assert.deepEqual(
    parseProjectImportRecord(JSON.stringify({ ...base, steps: [{ id: 'root', kind: 'node', status: 'weird' }] })),
    { ok: false, code: 'invalid_step_status', detail: 'weird' },
  )
  assert.deepEqual(
    parseProjectImportRecord(
      JSON.stringify({ ...base, steps: [{ id: 'root', kind: 'node', status: 'completed', trace: { attempt_id: 'attempt 1' } }] }),
    ),
    { ok: false, code: 'invalid_step_trace', detail: 'root' },
  )
})

test('按实收 UTF-8 字节、真实日期和步骤字段校验，支持缺失上游与旧记录可选状态', () => {
  const partial = {
    run_id: 'example-partial', source: 'imported', coverage: 'partial',
    started_at: '2024-02-29T10:00:00+08:00', steps: [{ id: 'reply', kind: 'model', parent_id: 'missing' }],
    missing_step_ids: ['missing'],
  }
  assert.equal(parseProjectImportRecord(JSON.stringify(partial)).ok, true)
  const malformed = [
    { ...partial, started_at: '2026-02-31T10:00:00Z' },
    { ...partial, steps: [{ id: 'search', kind: 'retrieval', retrieved: 'not an array' }] },
    { ...partial, steps: [{ id: 'search', kind: 'retrieval', retrieved: [{ source_id: 'sample', location: [] }] }] },
    { ...partial, steps: [{ id: 'reply', kind: 'model', input_messages: [{ role: 'user', content: [] }] }] },
    { ...partial, steps: [{ id: 'request', kind: 'tool', parameters: { amount: [] } }] },
    { ...partial, steps: [{ id: 'route', kind: 'node', name: 'Route', route: { condition: 'true' } }] },
    { ...partial, steps: [{ id: 'route', kind: 'node', extra_field: 'fixture' }] },
  ]
  for (const value of malformed) assert.equal(parseProjectImportRecord(JSON.stringify(value)).ok, false)
  const raw = JSON.stringify({ ...partial, final_output_summary: '证'.repeat(1000) })
  const atLimit = raw + ' '.repeat(256 * 1024 - new TextEncoder().encode(raw).byteLength)
  assert.equal(parseProjectImportRecord(atLimit).ok, true)
  assert.deepEqual(parseProjectImportRecord(atLimit + ' '), { ok: false, code: 'too_large' })
})

test('摘要如实反映实收步骤与提交方声明，不虚构步骤、不把自报摘要当作可判答复', () => {
  const complete = summarizeImportRecord(buildSampleImportRecord())
  assert.equal(complete.stepCount, 5)
  assert.equal(complete.partialEvidence, false)
  assert.equal(complete.declaredBuildSha256, build)
  assert.equal(complete.answerText, '120 万元')
  assert.deepEqual(complete.citation, { sourceId: 'sample', versionId: 'first', page: 2 })
  assert.deepEqual(complete.steps.map((step) => step.id), ['root', 'recall', 'rank', 'read', 'reply'])

  // 自报完整却没有步骤：实收 0 步，必须标为证据不完整
  const asserted = {
    run_id: 'b06-asserted-complete',
    source: 'imported' as const,
    coverage: 'complete' as const,
    status: 'completed' as const,
    final_output_summary: '本期收入为 120 万元。',
    steps: [],
  }
  const assertedSummary = summarizeImportRecord(asserted)
  assert.equal(assertedSummary.stepCount, 0)
  assert.equal(assertedSummary.partialEvidence, true)
  assert.equal(assertedSummary.answerText, null)
  assert.equal(assertedSummary.finalOutputSummary, '本期收入为 120 万元。')
  assert.equal(assertedSummary.declaredBuildSha256, null)
  assert.equal(assertedSummary.citation, null)

  // 部分轨迹并声明缺失步骤
  const partial = {
    run_id: 'b06-partial',
    source: 'imported' as const,
    coverage: 'partial' as const,
    status: 'completed' as const,
    missing_step_ids: ['uncaptured-retrieval'],
    framework_capture: {
      framework: 'langgraph' as const,
      version: 'fixture-1',
      capture_method: 'b06-fixture',
      source_ref: 'b06-finance-events',
      attempts: [{ id: 'attempt-1', status: 'completed' as const, coverage: 'partial' as const }],
    },
    steps: [
      {
        kind: 'model' as const,
        id: 'reply',
        status: 'completed' as const,
        output_summary: '120 万元',
        trace: { attempt_id: 'attempt-1', node_id: 'answer', depends_on: ['uncaptured-retrieval'] },
      },
    ],
    annotations: { source_ref: 'b06-finance-answer', schema_version: '1' as const, answer: { text: '120 万元', step_id: 'reply' } },
  }
  const partialSummary = summarizeImportRecord(partial)
  assert.equal(partialSummary.stepCount, 1)
  assert.equal(partialSummary.partialEvidence, true)
  assert.deepEqual(partialSummary.missingStepIds, ['uncaptured-retrieval'])
  assert.equal(partialSummary.citation, null)
  assert.equal(partialSummary.hasFrameworkCapture, true)
  assert.equal(partialSummary.frameworkName, 'langgraph')
})

test('构建匹配只比较记录声明与所选冻结计划绑定构建：一致、不符、未声明、未选计划', () => {
  const plan = makePlan()
  const match = summarizeImportRecord(buildSampleImportRecord())
  assert.equal(resolveBuildMatch(match, plan), 'match')
  assert.equal(resolveBuildMatch({ declaredBuildSha256: otherBuild }, plan), 'mismatch')
  assert.equal(resolveBuildMatch({ declaredBuildSha256: null }, plan), 'undeclared')
  assert.equal(resolveBuildMatch(match, null), 'unknown_plan')
  // 换一份绑定构建不同的冻结计划，同一记录即为不符
  assert.equal(resolveBuildMatch(match, makePlan(otherBuild)), 'mismatch')
  // 直接断言生产访问器，不在测试里重写实现
  assert.equal(planBuildSha256(plan), build)

  const mismatch = parseProjectImportRecord(mismatchedBuildText())
  assert.equal(mismatch.ok, true)
  if (mismatch.ok) {
    assert.equal(resolveBuildMatch(summarizeImportRecord(mismatch.record), plan), 'mismatch')
    assert.equal(mismatch.record.run_id, 'b06-complete-mismatch')
  }
})

test('目标绑定来自冻结计划：版本号与项目名之间保留 " · "，题目与依据不从记录读取', () => {
  const plan = makePlan()
  assert.equal(planVersionTag('v1'), 'v1')
  assert.equal(planVersionTag('1'), 'v1')
  const option = describeFrozenPlan(plan, '财报问答验证项目')
  assert.equal(option.label, '本地财务题本 v1 · 财报问答验证项目')
  assert.ok(option.label.includes(' v1 · '))
  assert.equal(option.buildSha256, build)
  assert.equal(option.manifestSha256, 'a'.repeat(64))
  assert.deepEqual(option.caseIds, ['income'])

  const target = describeImportTarget(plan, 'income')
  assert.ok(target)
  assert.equal(target?.caseId, 'income')
  assert.equal(target?.caseInputText, '本期收入是多少？')
  assert.deepEqual(target?.criteria.map((item) => item.id), ['amount', 'citation'])
  // 只取该题与检查项引用的出处，第 3 页不出现在本题依据里
  assert.deepEqual(target?.sources.map((item) => item.page), [2])
  assert.equal(describeImportTarget(plan, 'profit'), null)
})

test('保存闸门：未登录、只读、写权限失效、构建不符与未勾选授权均阻止，空输入与格式错同样阻止', () => {
  const plan = makePlan()
  const ready = parseProjectImportRecord(sampleImportText())
  const base = {
    plan,
    caseId: 'income',
    buildMatch: 'match' as const,
    authenticated: true,
    access: 'ready' as const,
    canWrite: true,
    writeDenied: false,
    consent: true,
    phase: 'idle' as const,
  }
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready }), null)
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, consent: false }), 'consent_missing')
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, authenticated: false }), 'sign_in_required')
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, canWrite: false }), 'read_only')
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, writeDenied: true }), 'write_denied')
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, access: 'failed' }), 'access_failed')
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, access: 'failed', consent: false }), 'consent_missing')
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, writeDenied: true, buildMatch: 'mismatch' }), 'build_mismatch')
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, access: 'pending' }), 'access_checking')
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, buildMatch: 'mismatch' }), 'build_mismatch')
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, phase: 'saving' }), 'saving')
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, plan: null }), 'no_plan')
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, caseId: 'profit' }), 'no_case')
  assert.equal(resolveSaveBlocker({ ...base, parsed: parseProjectImportRecord('') }), 'no_record')
  assert.equal(resolveSaveBlocker({ ...base, parsed: parseProjectImportRecord('{bad') }), 'invalid_record')
  // 构建不符优先于勾选缺失：即使已勾选也不放行
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, buildMatch: 'mismatch', consent: true }), 'build_mismatch')
  // 目标与权限先于记录核对：未选计划时不因记录格式错误而改报记录问题
  assert.equal(resolveSaveBlocker({ ...base, parsed: parseProjectImportRecord('{bad'), plan: null }), 'no_plan')
})

test('写权限失效真实可达且可恢复：403 后的 write_denied 不被只读分支截断', () => {
  const plan = makePlan()
  const ready = parseProjectImportRecord(sampleImportText())
  const base = {
    plan,
    caseId: 'income',
    buildMatch: 'match' as const,
    authenticated: true,
    access: 'ready' as const,
    canWrite: true,
    writeDenied: false,
    consent: true,
    phase: 'idle' as const,
  }
  // 403 之后 canWrite 为 false 且 writeDenied 为 true：必须报「写权限已失效」，而不是「只读」。
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, canWrite: false, writeDenied: true }), 'write_denied')
  assert.equal(isRetryableBlocker('write_denied'), true)
  assert.equal(isRetryableBlocker('read_only'), false)
  // 权限恢复后（重新核对通过、writeDenied 清除）保存重新放行，输入与勾选都不必重来。
  assert.equal(resolveSaveBlocker({ ...base, parsed: ready, canWrite: true, writeDenied: false }), null)
})

test('在途响应竞态：目标或序号变化后必须丢弃迟到响应', () => {
  const snapshot: ImportSaveSnapshot = {
    projectId: 'b06-finance',
    assessmentId: 'plan-1',
    caseId: 'income',
    recordText: 'sample-text',
  }
  const current: ImportSaveSnapshot = { ...snapshot }
  // 同一目标、同一序号：响应仍然有效
  assert.equal(
    isStaleSaveResponse({ mounted: true, seq: 3, currentSeq: 3, snapshot, current }),
    false,
  )
  // 序号前进（换记录、换计划或换题目都会递增序号）：响应过期
  assert.equal(
    isStaleSaveResponse({ mounted: true, seq: 3, currentSeq: 4, snapshot, current }),
    true,
  )
  // 目标变化：即使序号未变也必须丢弃
  assert.equal(
    isStaleSaveResponse({ mounted: true, seq: 3, currentSeq: 3, snapshot, current: { ...current, caseId: 'profit' } }),
    true,
  )
  assert.equal(
    isStaleSaveResponse({ mounted: true, seq: 3, currentSeq: 3, snapshot, current: { ...current, assessmentId: 'plan-2' } }),
    true,
  )
  assert.equal(
    isStaleSaveResponse({ mounted: true, seq: 3, currentSeq: 3, snapshot, current: { ...current, projectId: 'b06-other' } }),
    true,
  )
  assert.equal(
    isStaleSaveResponse({ mounted: true, seq: 3, currentSeq: 3, snapshot, current: { ...current, recordText: 'changed' } }),
    true,
  )
  // 组件已卸载：同样丢弃
  assert.equal(
    isStaleSaveResponse({ mounted: false, seq: 3, currentSeq: 3, snapshot, current }),
    true,
  )
})

test('授权勾选只在当前记录、计划与题目组合下有效，任何变化都自动重置', () => {
  const text = sampleImportText()
  const granted = consentSignature(text, 'plan-1', 'income')
  assert.equal(isConsentValid(granted, consentSignature(text, 'plan-1', 'income')), true)
  // 更换计划
  assert.equal(isConsentValid(granted, consentSignature(text, 'plan-2', 'income')), false)
  // 更换题目
  assert.equal(isConsentValid(granted, consentSignature(text, 'plan-1', 'profit')), false)
  // 更换记录内容（含仅改一个字符、或改写为紧凑 JSON）
  assert.equal(isConsentValid(granted, consentSignature(JSON.stringify(buildSampleImportRecord()), 'plan-1', 'income')), false)
  assert.equal(isConsentValid(granted, consentSignature(text.replace('120 万元', '121 万元'), 'plan-1', 'income')), false)
  // 清空
  assert.equal(isConsentValid(granted, consentSignature('', 'plan-1', 'income')), false)
  // 从未勾选
  assert.equal(isConsentValid('', consentSignature(text, 'plan-1', 'income')), false)
  // 首尾空白不算内容变化
  assert.equal(isConsentValid(granted, consentSignature('\n' + text + '\n', 'plan-1', 'income')), true)
})

test('四字段语义映射：来源、实收步骤、可判答复与构建分别如实呈现，不混同', () => {
  const declared = describeRunSummary(makeRunSummary(), false)
  assert.equal(declared.origin, 'import_declaration')
  assert.equal(declared.originLabel, '导入声明')
  assert.equal(declared.stepCount, 5)
  assert.equal(declared.hasRecordedAnswer, true)
  assert.equal(declared.answerLabel, '有可判答复')
  assert.equal(declared.buildMatch, true)
  assert.equal(declared.buildLabel, '构建一致')

  const platform = describeRunSummary(makeRunSummary({ origin: 'product_execution' }), false)
  assert.equal(platform.originLabel, '平台试跑')

  const unverified = describeRunSummary(
    makeRunSummary({ origin: 'unverified_record', step_count: 0, has_recorded_answer: false, build_match: null }),
    false,
  )
  assert.equal(unverified.originLabel, '未核实记录')
  assert.equal(unverified.stepCount, 0)
  assert.equal(unverified.answerLabel, '无可判答复')
  assert.equal(unverified.buildLabel, '未声明')

  const mismatch = describeRunSummary(makeRunSummary({ build_match: false }), true)
  assert.equal(mismatch.buildLabel, 'Build mismatch')
  assert.equal(mismatch.originLabel, 'Import declaration')
  assert.equal(mismatch.answerLabel, 'Answer recorded')

  const english = describeRunSummary(makeRunSummary({ origin: 'product_execution' }), true)
  assert.equal(english.originLabel, 'Platform run')
  assert.equal(english.buildLabel, 'Build matches')

  // 只有摘要、没有结构化答复的记录不能被推断为有可判答复
  const summaryOnly = describeRunSummary(makeRunSummary({ has_recorded_answer: false }), false)
  assert.equal(summaryOnly.answerLabel, '无可判答复')
})

test('B03 仅本地检查入口不退化：原有解析与默认「仅本地检查」行为保持不变', () => {
  // B03 本地 JSON 解析仍是同一套语义
  assert.deepEqual(parseImportedLocalRecord('{"case_id":"income","answer":"120 万元","page":2}'), {
    ok: true,
    record: {
      caseId: 'income',
      answer: '120 万元',
      page: 2,
      excerpt: false,
      excerptDeclared: null,
      sourceLabel: null,
      traceId: null,
    },
  })
  assert.deepEqual(parseImportedLocalRecord('{"case_id":"profit","answer":"30 万元"}'), {
    ok: false,
    code: 'unsupported_case',
  })
  // 项目导入解析器不接管 B03 的单题 JSON：缺 run_id 的本地记录仍由 B03 处理
  const localOnly: ProjectImportParseResult = parseProjectImportRecord('{"case_id":"income","answer":"120 万元","page":2}')
  assert.equal(localOnly.ok, false)
  // 空输入在两套解析器下都失败关闭
  assert.deepEqual(parseProjectImportRecord(''), { ok: false, code: 'empty' })
  assert.deepEqual(parseImportedLocalRecord(''), { ok: false, code: 'empty' })
})
