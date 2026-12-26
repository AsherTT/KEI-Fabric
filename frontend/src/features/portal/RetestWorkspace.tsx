import { useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import {
  ArrowDownRight, ArrowLeft, ArrowRight, ChartNoAxesColumn, ChevronRight, CircleCheck, Clock3,
  Coins, Flag, Info, Layers, ListChecks, RotateCcw, ShieldCheck, TriangleAlert,
} from 'lucide-react'
import { listWorkspaceIssues, listWorkspaceRetests, listWorkspaceRetestSources, ProjectRequestError,
  readFrozenExperiment, readProjectRunEvidence, readRetestSourceReport, readWorkspaceIssue, readWorkspaceRetest, saveWorkspaceRetest,
  type LocalRetestSubmission, type WorkspaceIssue, type WorkspaceIssueFilter, type WorkspaceRetest } from '@/api/client'
import type { components } from '@/api/generated'
import { Button } from '@/components/ui/button'
import { Choice } from '@/components/ui/choice'
import { AnalysisBack, AnalysisLink, AnalysisMismatch, AnalysisPager, AnalysisResult, statusText, useAnalysis,
  useAnalysisRead, type AnalysisCopy } from './AnalysisUI'
import { analysisComparisonHref, analysisReportHref, analysisRunHref, humanReviewHref } from './analysisRoutes'
import { projectRunsHref } from './projectRunRoutes'
import { RunSegments } from './ProjectRunBoard'
import { findSource } from './recordLabels'
import { experimentHref } from './shared'
import { directoryCursor, directoryKey, isDefinitive, isDenied, positive, QualityDialog, useQualityAddress, useQualityWrite } from './QualityUI'
import { workspaceHref } from './workspaceNavigation'

type Scenario = components['schemas']['ScenarioIssue']
type ComparedCase = components['schemas']['ComparedCase']
type RetestRound = ComparedCase['rounds'][number]
type ReportChoice = components['schemas']['ReportEntry']
type RetestEntry = components['schemas']['RetestEntry']
type LegacyIssue = NonNullable<WorkspaceIssue['legacy']>
type LegacyRetest = NonNullable<WorkspaceRetest['legacy']>
type FrozenExperiment = components['schemas']['FrozenExperiment']

function decisionText(choice: 'hold' | 'adoptable', t: AnalysisCopy) {
  return choice === 'hold' ? t('已记录暂缓', 'Historical hold') : t('已记录采用', 'Historical adoption')
}

function reportReference(entry: ReportChoice) { return { kind: entry.kind, id: entry.id, digest: entry.sha256 } }

function RetestSourceChoice({ issue, control, caseId, version, title, selected, choose }: {
  issue: Scenario; control: boolean; caseId?: string; version?: string; title: string; selected?: ReportChoice;
  choose: (choice: ReportChoice | undefined) => void
}) {
  const { t, project } = useAnalysis()
  const [page, setPage] = useState<{ value: NonNullable<ReturnType<typeof directoryCursor>>; before: boolean }>()
  const result = useAnalysisRead(['retest-sources', issue.id, issue.source_sha256, control, caseId, version, page], signal =>
    listWorkspaceRetestSources(project, issue.id, { issue_sha: issue.source_sha256, control, case_id: caseId, version },
      { after: page?.value, before: page?.before }, signal))
  return <fieldset className="quality-source-choice"><legend>{title}</legend>
    <AnalysisResult result={result}>{data => {
      const rows = selected && !data.items.some(item => item.id === selected.id) ? [selected, ...data.items] : data.items
      return <>
        <select aria-label={title} value={selected?.id ?? ''} onChange={event => choose(rows.find(item => item.id === event.target.value))}>
          <option value="">{rows.length ? t('选择已存报告', 'Select a saved report') : t('暂无可选报告', 'No matching reports')}</option>
          {rows.map(item => <option key={item.id} value={item.id}>{item.case_id} · {item.version} · {item.run_id}</option>)}
        </select>
        {selected && <AnalysisLink href={analysisReportHref(project, reportReference(selected))}
          anchor={`quick-retest-${control ? 'original' : 'repair'}-${selected.id}`}>{t('核对冻结报告', 'Check frozen report')}</AnalysisLink>}
        {(data.previous || data.next) && <AnalysisPager start={data.start} end={data.start + rows.length - 1} total={data.total}
          previous={data.previous ? () => setPage({ value: data.previous!, before: true }) : undefined}
          next={data.next ? () => setPage({ value: data.next!, before: false }) : undefined} />}
      </>
    }}</AnalysisResult>
  </fieldset>
}

type PendingRetests = Map<string, LocalRetestSubmission>

function RetestEditor({ issue, saved, memory, accessChanged }: {
  issue: Scenario; saved: (id: string, sha: string) => void; memory: PendingRetests; accessChanged: () => void
}) {
  const { t, project } = useAnalysis()
  const write = useQualityWrite()
  const [control, setControl] = useState<ReportChoice>()
  const [wrong, setWrong] = useState<ReportChoice>()
  const [repair, setRepair] = useState<ReportChoice>()
  const [pending, setPending] = useState(() => memory.get(issue.id))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(true)

  async function submit() {
    if (busy) return
    if (!pending && (!control || !wrong)) return
    const source = pending ?? {
      issue_sha256: issue.source_sha256, confirmed: true,
      source: {
        id: crypto.randomUUID(), control_case_id: control!.case_id, repair_version_id: wrong!.version,
        original_control: { kind: 'report', report_id: control!.id },
        repair_cases: {
          [issue.source.original.case_id]: { kind: 'report', report_id: wrong!.id },
          ...(repair ? { [repair.case_id]: { kind: 'report' as const, report_id: repair.id } } : {}),
        },
        allowed_changes: ['build'],
      },
    } satisfies LocalRetestSubmission
    setPending(source)
    memory.set(issue.id, source)
    setBusy(true)
    setError('')
    try {
      const result = await write(signal => saveWorkspaceRetest(project, issue.id, source, signal), async (stored, signal) => {
        if (!stored.scenario || stored.scenario.snapshot.id !== source.source.id) throw new AnalysisMismatch()
        const visible = await readWorkspaceRetest(project, issue.id, source.source.id,
          { issue_sha: issue.source_sha256, sha256: stored.scenario.sha256 }, signal)
        const currentIssue = await readWorkspaceIssue(project, issue.id, issue.source_sha256, signal)
        if (visible.scenario?.sha256 !== stored.scenario.sha256 || !currentIssue.can_save) throw new ProjectRequestError(403)
      })
      if (!result.scenario) throw new AnalysisMismatch()
      setPending(undefined)
      memory.delete(issue.id)
      setOpen(false)
      setControl(undefined)
      setWrong(undefined)
      setRepair(undefined)
      saved(result.scenario.snapshot.id, result.scenario.sha256)
    } catch (failure) {
      if (isDefinitive(failure)) {
        setPending(undefined)
        memory.delete(issue.id)
      }
      if (isDenied(failure)) {
        setControl(undefined)
        setWrong(undefined)
        setRepair(undefined)
        accessChanged()
      }
      setError(isDenied(failure) ? t('当前来源或权限已变化。', 'Access to the source changed.')
        : isDefinitive(failure) ? t('已存来源或请求不匹配，请重新核对。', 'Check the saved sources and request details.')
          : t('尚未确认保存结果，请恢复原请求。', 'The save outcome is unknown. Recover the original request.'))
    } finally { setBusy(false) }
  }

  return <details className="analysis-card quality-retest-editor" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><RotateCcw aria-hidden="true" />{t('保存局部复测', 'Save a local retest')}</summary>
    <p>{t('选择已保存的原错修复和正常对照。对照缺测会保留为证据缺口。',
      'Choose saved evidence for the fix and the normal control. A missing control stays visible as an evidence gap.')}</p>
    {!pending && <div className="quality-forms-grid">
      <RetestSourceChoice issue={issue} control title={t('原版正常对照', 'Original normal control')} selected={control}
        choose={value => { setControl(value); setRepair(undefined) }} />
      <RetestSourceChoice issue={issue} control={false} title={t('修复版原错题', 'Repair of the original regression')}
        caseId={issue.source.original.case_id} selected={wrong} choose={value => { setWrong(value); setRepair(undefined) }} />
      {control && wrong && <RetestSourceChoice key={`${control.case_id}/${wrong.version}`} issue={issue} control={false}
        title={t('修复版正常对照', 'Normal control on the repair build')} caseId={control.case_id} version={wrong.version}
        selected={repair} choose={setRepair} />}
    </div>}
    {error && <p className="quality-warning" role="alert">{error}</p>}
    <div className="quality-actions"><Button type="button" disabled={busy || !pending && (!control || !wrong)} onClick={() => void submit()}>
      {busy ? t('正在核对…', 'Checking…') : pending ? t('恢复本次请求', 'Recover this request') : t('确认保存局部复测', 'Confirm local retest')}<ArrowRight />
    </Button></div>
  </details>
}

function ReadReportLink({ id, digest, anchor, criterion }: { id: string; digest: string; anchor: string; criterion?: string }) {
  const { project, t } = useAnalysis()
  const result = useAnalysisRead(['retest-report-origin', id, digest], async signal => {
    const data = await readRetestSourceReport(project, id, signal)
    if (data.snapshot.id !== id || data.sha256 !== digest) throw new AnalysisMismatch()
    return data
  })
  return <AnalysisResult result={result}>{report => {
    const route = analysisReportHref(project, { kind: report.snapshot.kind, id, digest })
    const query = criterion ? '?' + new URLSearchParams({
      view: 'questions', question: report.snapshot.score.binding.case_id, evidence_check: criterion,
    }) : ''
    return <AnalysisLink anchor={anchor} href={route + query}>{t('冻结报告', 'Frozen report')}</AnalysisLink>
  }}</AnalysisResult>
}

function RetestRunEvidence({ round, refId }: { round: RetestRound; refId: string }) {
  const { project, t } = useAnalysis()
  const result = useAnalysisRead(['retest-run', round.run_id, round.run_sha256], async signal => {
    const data = await readProjectRunEvidence(project, round.run_id!, signal)
    if (data.id !== round.run_id || data.run_sha256 !== round.run_sha256) throw new AnalysisMismatch()
    return data
  })
  return <AnalysisResult result={result}>{data => <>
    <p className="quality-excerpt">{data.answer?.text ?? data.delivered_output ?? t('暂无已证实答复。', 'A delivered answer is unavailable.')}</p>
    {data.references.length > 0 && <details><summary>{t('答复引用', 'Answer references')} · {data.references.length}</summary>
      {data.references.map(material => <section key={material.sha256 + material.page}>
        <h4>{material.source_id} · {material.version_id} · {material.page}</h4><p>{material.text}</p><code>{material.sha256}</code>
      </section>)}</details>}
    <AnalysisLink anchor={refId} href={projectRunsHref(project, { kind: 'record', id: data.id })}>
      {t('执行记录', 'Execution record')} · {data.id}</AnalysisLink>
    {data.coverage !== 'complete' && <p className="quality-warning">{t('回执未完整采集。', 'Evidence capture is incomplete.')}</p>}
  </>}</AnalysisResult>
}

function RetestCase({ value, side }: { value: ComparedCase; side: string }) {
  const { t } = useAnalysis()
  const build = value.conditions.build?.facts
  const ref = value.source?.kind === 'report' ? value.source.report_id : undefined
  return <section className="quality-pair-side">
    <h3>{side}</h3><strong>{build?.version_id ?? t('无冻结构建', 'No frozen build')}</strong>
    {build?.build_sha256 && <code>{build.build_sha256}</code>}
    {ref && value.report_sha256 && <ReadReportLink id={ref} digest={value.report_sha256} anchor={`retest-report-${value.case_id}-${side}`} />}
    {!value.rounds.length && <p>{t('当前题缺少复测记录。', 'No retest record for this question.')}</p>}
    {value.rounds.map(round => <details key={round.number} open={value.rounds.length === 1 || undefined}>
      <summary>{t('第', 'Round')} {round.number} · {statusText(round.status, t)}</summary>
      {round.run_id && round.run_sha256 ? <RetestRunEvidence round={round} refId={`retest-run-${value.case_id}-${side}-${round.number}`} />
        : <p>{t('没有可核的运行回执。', 'A verifiable receipt is unavailable.')}</p>}
      <ul>{round.checks.map(check => <li key={check.id}>{check.id} · {statusText(check.status, t)}</li>)}</ul>
    </details>)}
  </section>
}

function Pair({ value, heading }: { value: components['schemas']['ComparedRetestCase']; heading: string }) {
  const { t } = useAnalysis()
  return <section className="analysis-card quality-pair"><h2>{heading} · {value.original.case_id}</h2>
    <div className="quality-evidence-pair"><RetestCase value={value.original} side={t('原版', 'Original')} />
      <RetestCase value={value.repaired} side={t('修复版', 'Repair')} /></div>
    {!!value.difference.differences.length && <details><summary>{t('条件核对', 'Conditions')}</summary>
      <ul>{value.difference.differences.map(diff => <li key={diff.field}>{diff.field} · {
        diff.disposition === 'allowed' ? t('获准变更', 'Allowed change') : diff.disposition === 'unverified'
          ? t('证据不足', 'Insufficient evidence') : t('条件不同', 'Conditions differ')}</li>)}</ul>
    </details>}
  </section>
}

function GateList({ gates }: { gates: NonNullable<WorkspaceRetest['gates']> }) {
  const { t } = useAnalysis()
  const control = { passed: t('保持通过', 'Still passes'), regressed: t('正常对照退化', 'Control regressed'),
    missing: t('缺少回执', 'Evidence missing'), incomparable: t('条件不同', 'Conditions differ') }[gates.normal_control]
  const controlTone = gates.normal_control === 'passed' ? 'good' : gates.normal_control === 'regressed' ? 'danger' : 'warn'
  const values: Array<[string, string, 'good' | 'warn' | 'danger']> = [
    [t('整批回归', 'Batch regression'), t('缺少关联依据', 'Evidence not linked'), 'warn'],
    [t('正常对照', 'Normal control'), control, controlTone],
    [t('关键题覆盖', 'Critical coverage'), t('缺少关联依据', 'Evidence not linked'), 'warn'],
    [t('评分器用途验证', 'Scorer validation'), gates.scorer_use === 'unlinked'
      ? t('缺少独立用途证据', 'Independent purpose evidence missing') : t('用途待核对', 'Purpose unconfirmed'), 'warn'],
  ]
  return <dl className="quality-gates" aria-label={t('采用条件', 'Adoption checks')}>
    {values.map(([label, status, tone]) => {
      const Icon = tone === 'good' ? CircleCheck : tone === 'danger' ? TriangleAlert : Clock3
      return <div key={label} className={`quality-gate-cell is-${tone}`}>
        <dt><Icon aria-hidden="true" /><span>{label}</span></dt>
        <dd>{status}</dd>
        <ChevronRight aria-hidden="true" className="quality-gate-arrow" />
      </div>
    })}
  </dl>
}

function LegacyJudgment({ result, experiment, caseId, version, heading }: {
  result: components['schemas']['CaseJudgment']; experiment: FrozenExperiment; caseId: string; version: string; heading: string
}) {
  const { t } = useAnalysis()
  const { suite } = experiment.manifest
  const question = suite.cases.find(item => item.id === caseId)
  const criterion = suite.rule.criteria.find(item => item.id === question?.criterion_id)
  const output = result.attempt?.output
  const answer = output?.kind === 'answer' ? output : undefined
  const source = findSource(suite.sources, question?.source)
  const citation = findSource(suite.sources, answer?.citation)
  return <section>
    <h3>{heading} · {version}</h3>
    <p>{statusText(result.status === 'unjudged' ? 'unverified' : result.status, t)}
      {result.attempt && ` · ${t('尝试', 'Attempt')} ${result.attempt.attempt}`}</p>
    {answer ? <p>{answer.text}</p>
      : <p>{t('历史答复缺失。', 'No historical answer retained.')}{result.reason && ' · ' + result.reason}</p>}
    {criterion && question ? <p>{t('判定标准', 'Criterion')} · {criterion.id} · {criterion.condition} · {question.expected}</p>
      : <p>{t('历史判据缺失。', 'No historical criterion retained.')}</p>}
    {source && <details><summary>{t('冻结参考原文', 'Frozen reference text')} · {source.title} · {source.page}</summary>
      <p>{source.text}</p></details>}
    {answer?.citation && <p>{t('答复引用', 'Answer citation')} · {answer.citation.source_id} · {answer.citation.version_id} · {answer.citation.page}</p>}
    {citation && citation !== source && <p>{citation.text}</p>}
    {answer?.citation && !citation && <p>{t('引用原文缺失。', 'The cited excerpt was not retained.')}</p>}
  </section>
}

function LegacyIssueOrigin({ issue }: { issue: LegacyIssue }) {
  const { t, project } = useAnalysis()
  const diagnosis = issue.diagnosis
  if (!diagnosis) return <section className="analysis-card"><h2>{t('原问题', 'Original problem')}</h2>
    <p>{t('该历史问题未关联可核对的诊断。', 'No verifiable diagnosis is linked to this historical problem.')}</p></section>
  const report = diagnosis.report
  return <section className="analysis-card quality-issue-source">
    <h2>{diagnosis.case_id} · {t('原问题诊断', 'Original problem diagnosis')}</h2>
    <p>{t('诊断编号', 'Diagnosis ID')} · <code>{diagnosis.id}</code></p>
    <p>{diagnosis.experiment_id} · {diagnosis.version_id} · {t('尝试', 'Attempt')} {diagnosis.attempt}</p>
    {report ? <>
      <p>{report.next_check}</p>
      <p>{t('原诊断结果', 'Original diagnosis result')} · {statusText(
        report.comparison.candidate.status === 'unjudged' ? 'unverified' : report.comparison.candidate.status, t)}</p>
      {report.comparison.candidate.attempt?.output.kind === 'answer'
        ? <p>{report.comparison.candidate.attempt.output.text}</p>
        : <p>{t('历史答复缺失。', 'No historical answer retained.')}</p>}
      <p>{t('实验清单摘要', 'Experiment manifest digest')} · <code>{report.manifest_sha256}</code></p>
      {report.evidence_status === 'available' && report.evidence_sha256
        ? <p>{t('原诊断回执摘要', 'Original diagnosis evidence digest')} · <code>{report.evidence_sha256}</code></p>
        : <p>{t('原诊断回执缺失或无法核对。', 'Original diagnosis evidence is missing or unverifiable.')}</p>}
      {!!report.failed_steps.length && <ul>{report.failed_steps.map(step => <li key={step.id}>{step.name} · {step.error_code}</li>)}</ul>}
    </> : <p>{t('历史诊断正文缺失。', 'No historical diagnosis report retained.')}</p>}
    <AnalysisLink href={experimentHref(project, diagnosis.experiment_id, 'quality', diagnosis.case_id) + '?repair=1'}
      anchor="quality-legacy-workflow">{t('打开原实验工作流', 'Open original experiment workflow')}</AnalysisLink>
  </section>
}

function LegacyRetestEvidence({ row, issue }: { row: LegacyRetest; issue: LegacyIssue }) {
  const { t, project } = useAnalysis()
  const diagnosis = issue.diagnosis!
  const result = useAnalysisRead(['legacy-retest-evidence', diagnosis.id, row.id, row.repair_manifest_sha256], async signal => {
    const [original, repair] = await Promise.all([
      readFrozenExperiment(project, diagnosis.experiment_id, signal),
      readFrozenExperiment(project, row.experiment_id, signal),
    ])
    if (original.manifest.id !== diagnosis.experiment_id || original.manifest_sha256 !== diagnosis.report?.manifest_sha256 ||
      repair.manifest.id !== row.experiment_id || repair.manifest_sha256 !== row.repair_manifest_sha256 ||
      repair.manifest.candidate.id !== row.repair_version_id) throw new AnalysisMismatch()
    return { original, repair }
  })
  return <section className="analysis-card">
    <h2>{t('历史实验复测', 'Legacy experiment retest')} · {row.repair_version_id}</h2>
    <p><code>{row.id}</code> · {row.results.assessment === 'eligible' ? t('局部复测通过', 'Local checks passed')
      : row.results.assessment === 'hold' ? t('局部复测阻断', 'Local checks blocked') : t('局部复测待核对', 'Local checks pending')}</p>
    <p>{row.decision ? decisionText(row.decision.choice, t) : t('尚未记录决定', 'No recorded decision')}
      {row.decision && ` · ${row.decision.reason}`}</p>
    <AnalysisResult result={result}>{({ original, repair }) => <>
      {([[row.results.wrong_case, t('原错题', 'Original regression')],
        [row.results.control_case, t('正常对照', 'Normal control')]] as const).map(([pair, label]) =>
        <section className="quality-pair" key={pair.case_id}>
          <h3>{label} · {pair.case_id}</h3>
          <div className="quality-evidence-pair">
            <LegacyJudgment result={pair.original} experiment={original} caseId={pair.case_id} version={diagnosis.version_id}
              heading={t('原版', 'Original')} />
            <LegacyJudgment result={pair.repaired} experiment={repair} caseId={pair.case_id} version={row.repair_version_id}
              heading={t('修复版', 'Repair')} />
          </div>
        </section>)}
      <details className="quality-provenance"><summary>{t('复测构建', 'Retest builds')}</summary>
        <p>{diagnosis.version_id} · <code>{repair.manifest.baseline.build_sha256}</code></p>
        <p>{row.repair_version_id} · <code>{row.repair_version.build_sha256}</code></p>
        <code>{row.repair_manifest_sha256}</code>
      </details>
    </>}</AnalysisResult>
  </section>
}

function RetestResults({ data, details, showDetails }: { data: WorkspaceRetest; details: boolean; showDetails: () => void }) {
  const { t } = useAnalysis()
  if (!data.scenario || !data.gates) return null
  const { snapshot, decision, sha256 } = data.scenario
  const { results } = snapshot
  const blocked = {
    wrong_case_not_fixed: t('原错未修复', 'Original regression persists'), control_regressed: t('正常对照退化', 'Control regressed'),
    missing_core_evidence: t('缺少复测证据', 'Retest evidence missing'), incomparable_conditions: t('条件不同', 'Conditions differ'),
  }
  const suggestion = t('建议暂缓', 'Hold recommended')
  const wrongCounts = results.wrong_case.repaired.counts
  const controlCounts = results.control_case.repaired.counts
  const origWrong = results.wrong_case.original.counts
  const origControl = results.control_case.original.counts
  const origTotal = Math.max(origWrong.planned + origControl.planned, 1)
  const origPassed = origWrong.passed + origControl.passed
  const origFailed = origWrong.failed + origControl.failed
  const origPending = Math.max(0, origTotal - origPassed - origFailed)
  const repTotal = Math.max(wrongCounts.planned + controlCounts.planned, 1)
  const repPassed = wrongCounts.passed + controlCounts.passed
  const repFailed = wrongCounts.failed + controlCounts.failed
  const repPending = Math.max(0, repTotal - repPassed - repFailed)
  const controlDanger = data.gates.normal_control === 'regressed'
  const wrongDanger = wrongCounts.planned > 0 && wrongCounts.passed < wrongCounts.planned
  const origVer = snapshot.original_build.version_id
  const repVer = snapshot.repair_build.version_id
  const barRows = [
    {
      label: origVer,
      passed: origPassed,
      failed: origFailed,
      pending: origPending,
      total: origTotal,
      tone: 'base' as const,
    },
    {
      label: repVer,
      passed: repPassed,
      failed: repFailed,
      pending: repPending,
      total: repTotal,
      tone: 'repair' as const,
    },
  ]
  const roundLabel = (item: ComparedCase) => {
    const first = item.rounds[0]
    if (!first) return t('缺少复测记录', 'No retest record')
    return statusText(first.status, t)
  }
  const caseHighlights = [
    {
      id: results.wrong_case.original.case_id,
      kind: t('原错题', 'Original regression'),
      statusLabel: wrongDanger ? t('原错未修复', 'Still failing') : t('已修复', 'Fixed'),
      tone: wrongDanger ? 'danger' as const : 'fixed' as const,
      before: roundLabel(results.wrong_case.original),
      after: roundLabel(results.wrong_case.repaired),
    },
    {
      id: results.control_case.original.case_id,
      kind: t('正常对照', 'Normal control'),
      statusLabel: controlDanger ? t('关键退步', 'Control regressed') : t('保持通过', 'Still passes'),
      tone: controlDanger ? 'danger' as const : 'keep' as const,
      before: roundLabel(results.control_case.original),
      after: roundLabel(results.control_case.repaired),
    },
  ]
  const netGain = repPassed - origPassed
  const regressedCount = (controlDanger ? 1 : 0) + (wrongDanger && origWrong.passed > wrongCounts.passed ? 1 : 0)
  return <>
    {details ? <div key="pairs" className="analysis-stack kei-panel-enter">
      <Pair value={results.wrong_case} heading={t('原错题', 'Original regression')} />
      <Pair value={results.control_case} heading={t('正常对照', 'Normal control')} />
    </div> : <div key="overview" className="analysis-stack kei-panel-enter">
      <div className="quality-retest-metrics" role="group" aria-label={t('复测步骤指标', 'Retest step metrics')}>
        <button type="button" className={'quality-step-card' + (wrongDanger ? ' is-danger' : '')} onClick={showDetails}>
          <div className="quality-step-head"><ListChecks aria-hidden="true" /><span>{t('原错题', 'Original regression')}</span><ChevronRight aria-hidden="true" /></div>
          <div className="quality-step-num"><strong>{wrongCounts.passed} / {wrongCounts.planned}</strong><small>{t('修复', 'fixed')}</small></div>
        </button>
        <button type="button" className={'quality-step-card' + (controlDanger ? ' is-danger' : '')} onClick={showDetails}>
          <div className="quality-step-head"><ShieldCheck aria-hidden="true" /><span>{t('正常对照', 'Normal control')}</span><ChevronRight aria-hidden="true" /></div>
          <div className="quality-step-num"><strong>{controlCounts.passed} / {controlCounts.planned}</strong><small>{t('通过', 'passed')}</small></div>
        </button>
        <button type="button" className="quality-step-card is-warn" onClick={showDetails}>
          <div className="quality-step-head"><Layers aria-hidden="true" /><span>{t('整批回归', 'Batch regression')}</span><ChevronRight aria-hidden="true" /></div>
          <div className="quality-step-num"><strong>{t('证据缺口', 'Evidence gap')}</strong></div>
        </button>
        <button type="button" className="quality-step-card" onClick={showDetails}>
          <div className="quality-step-head"><Flag aria-hidden="true" /><span>{t('采用决定', 'Version decision')}</span><ChevronRight aria-hidden="true" /></div>
          <div className="quality-step-num"><strong>{decision ? decisionText(decision.record.choice, t) : suggestion}</strong></div>
        </button>
      </div>
      <GateList gates={data.gates} />
      <div className="quality-retest-overview">
        <section className="analysis-card quality-retest-panel">
          <header>
            <h2><ChartNoAxesColumn aria-hidden="true" />{t('局部结果', 'Local results')}</h2>
            <QualityDialog title={t('统计口径', 'How it counts')} trigger={<button type="button" className="analysis-link">
              {t('统计口径', 'How it counts')}<Info aria-hidden="true" />
            </button>}>
              <p>{t('局部结果基于当前冻结复测中的原错题与正常对照计算，不含未关联的整批回归数据。',
                'Local results count only the frozen original regression and normal control cases in this retest.')}</p>
              <p>{t('原版通过 / 未通过 / 待复核', 'Original pass / fail / pending')} · {origPassed} / {origFailed} / {origPending}</p>
              <p>{t('修复版通过 / 未通过 / 待复核', 'Repair pass / fail / pending')} · {repPassed} / {repFailed} / {repPending}</p>
            </QualityDialog>
          </header>
          <div className="quality-rt-delta">
            <strong>
              {results.assessment === 'eligible'
                ? t(`通过题数净增 ${netGain >= 0 ? '+' : ''}${netGain} 道`, `Net change of ${netGain >= 0 ? '+' : ''}${netGain} pass`)
                : t('局部复测存在阻断', 'Local retest has blockers')}
            </strong>
            <span className="quality-delta-pill is-good">{t('修复', 'Fixed')} {wrongCounts.passed}</span>
            <span className={'quality-delta-pill' + (regressedCount > 0 ? ' is-danger' : ' is-good')}>
              {t('退步', 'Regressed')} {regressedCount}
            </span>
          </div>
          <div className="quality-retest-bars">
            {barRows.map(bar => <div key={bar.label} className="quality-retest-bar-row">
              <span className="quality-bar-label" title={bar.label}>{bar.label}</span>
              <div className="quality-bar-track" aria-hidden="true">
                <i className={bar.tone === 'repair' ? 'is-repair' : 'is-base'} style={{ width: `${(bar.passed / bar.total) * 100}%` }} />
                <i className="is-fail" style={{ width: `${(bar.failed / bar.total) * 100}%` }} />
                <i className="is-pending" style={{ width: `${(bar.pending / bar.total) * 100}%` }} />
              </div>
              <strong>{((bar.passed / bar.total) * 100).toFixed(1)}%</strong>
              <small className="quality-rt-counts">
                <span className={bar.tone === 'repair' ? 'is-repair-dot' : 'is-base-dot'}>{t('通过', 'Pass')} {bar.passed}</span>
                <span className="is-fail-dot">{t('未通过', 'Fail')} {bar.failed}</span>
                <span className="is-pending-dot">{t('待复核', 'Pending')} {bar.pending}</span>
              </small>
            </div>)}
          </div>
          {!!results.blockers.length && <ul className="quality-blocker-list">
            {results.blockers.map(blocker => <li key={blocker} className="quality-warning">{blocked[blocker]}</li>)}
          </ul>}
          <div className="quality-rt-metrics">
            <div className="quality-rt-metric-card">
              <b><Clock3 aria-hidden="true" />{t('整批耗时', 'Elapsed time')}</b>
              <span>—<ArrowRight aria-hidden="true" /><strong>—</strong></span>
            </div>
            <div className="quality-rt-metric-card">
              <b><Coins aria-hidden="true" />{t('估算费用', 'Est. cost')}</b>
              <span>—<ArrowRight aria-hidden="true" /><strong>—</strong></span>
            </div>
          </div>
        </section>
        <section className="analysis-card quality-retest-panel quality-decision-panel">
          <header>
            <h2><Flag aria-hidden="true" />{t('版本决定', 'Version decision')}</h2>
            <small title={snapshot.id}>{repVer} · {snapshot.id.slice(0, 8)}</small>
          </header>
          <h3 className={controlDanger || wrongDanger ? 'quality-decision-headline is-danger' : 'quality-decision-headline'}>
            {decision ? decisionText(decision.record.choice, t) : suggestion}
          </h3>
          <p>{decision ? decision.record.reason : t('尚未记录决定，建议先补齐整批依据后再采用。', 'No decision has been recorded yet. Complete full-run evidence before adopting.')}</p>
          <div className="quality-contrast-list">
            {caseHighlights.map(item => <button type="button" key={item.id}
              className={'quality-contrast-item' + (item.tone === 'danger' ? ' is-danger' : '')} onClick={showDetails}>
              <span className="quality-contrast-id">{item.id}</span>
              <strong>{item.kind}</strong>
              <span className={`quality-contrast-badge is-${item.tone}`}>
                {item.tone === 'danger' ? <ArrowDownRight aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
                {item.statusLabel}
              </span>
              <ChevronRight aria-hidden="true" />
              <span className="quality-contrast-answer">
                <b>{origVer}</b> {item.before}
                <ArrowRight aria-hidden="true" />
                <b>{repVer}</b> {item.after}
              </span>
            </button>)}
          </div>
          <div className="quality-decision-foot">
            <button type="button" className="analysis-link" onClick={showDetails}>
              {t('对照 2 道题', 'Compare 2 cases')}<ChevronRight aria-hidden="true" />
            </button>
            <QualityDialog title={t('核对决定依据', 'Review decision evidence')} trigger={<Button type="button" className="quality-save-btn">
              {decision ? t('查看历史依据', 'View historical evidence') : t('查看暂缓原因', 'Why hold?')}
              <ArrowRight aria-hidden="true" />
            </Button>}>
              <GateList gates={data.gates} />
              {decision ? <p>{decisionText(decision.record.choice, t)} · {decision.record.reason}</p>
                : <p>{t('这是暂缓建议，尚未记录决定。', 'This is a hold recommendation. No decision has been recorded.')}</p>}
              {!!results.blockers.length && <ul>{results.blockers.map(blocker => <li key={blocker}>{blocked[blocker]}</li>)}</ul>}
              <div className="quality-provenance-inline">
                <p>{data.created_by_me ? t('由本人保存', 'Saved by you') : t('已存项目记录', 'Existing project record')}</p>
                <code>{sha256}</code>
                <code>{snapshot.repair_standard_sha256}</code>
              </div>
            </QualityDialog>
          </div>
        </section>
      </div>
    </div>}
    <details className="quality-provenance quality-slim-disclosure"><summary>{t('复测记录依据', 'Retest record evidence')}</summary>
      <p>{data.created_by_me ? t('由本人保存', 'Saved by you') : t('已存项目记录', 'Existing project record')}</p>
      <code>{sha256}</code><code>{snapshot.repair_standard_sha256}</code>
    </details>
  </>
}

function SelectedRetest({ issue, id, sha }: { issue: WorkspaceIssue; id: string; sha?: string }) {
  const { project } = useAnalysis()
  const { params, update } = useQualityAddress()
  const entity = (issue.scenario ?? issue.legacy)!
  const issueSha = issue.scenario?.source_sha256
  const result = useAnalysisRead(['workspace-retest', entity.id, id, issueSha, sha], signal =>
    readWorkspaceRetest(project, entity.id, id, { issue_sha: issueSha, sha256: sha }, signal))
  return <AnalysisResult result={result}>{data => data.legacy && issue.legacy
    ? <LegacyRetestEvidence row={data.legacy} issue={issue.legacy} />
    : <RetestResults data={data} details={params.get('view') === 'pairs'} showDetails={() => update({ view: 'pairs' })} />
  }</AnalysisResult>
}

function IssueOrigin({ issue }: { issue: Scenario }) {
  const { project, t } = useAnalysis()
  const source = issue.source
  const ref = source.reference
  if (ref.kind === 'report') return <ReadReportLink id={ref.report_id} digest={source.source_sha256}
    criterion={ref.criterion_id} anchor="retest-original-report" />
  const href = ref.kind === 'comparison'
    ? analysisComparisonHref(project, ref.comparison_id, ref.variant_id, source.source_sha256) + '?' +
      new URLSearchParams({ view: 'questions', q: ref.case_id, evidence_case: ref.case_id,
        evidence_round: String(ref.round), evidence_check: ref.check_id })
    : analysisRunHref(project, 'diagnosis', ref.run_id, source.source_sha256) + '?' +
      new URLSearchParams({ criterion: ref.finding_id, evidence_finding: ref.finding_id })
  return <AnalysisLink href={href} anchor="retest-original-problem">{t('打开原问题依据', 'Open the original problem source')}</AnalysisLink>
}

function IssueWorkspace({ id, sourceSha, memory, picker }: {
  id: string; sourceSha?: string; memory: PendingRetests; picker: ReactNode
}) {
  const { project } = useAnalysis()
  const result = useAnalysisRead(['workspace-issue', id, sourceSha], signal => readWorkspaceIssue(project, id, sourceSha, signal))
  return <AnalysisResult result={result}>{issue => <IssueHistory issue={issue} memory={memory} picker={picker}
    accessChanged={() => { memory.delete(id); void result.refetch() }} />}</AnalysisResult>
}

function IssueHistory({ issue, memory, accessChanged, picker }: {
  issue: WorkspaceIssue; memory: PendingRetests; accessChanged: () => void; picker: ReactNode
}) {
  const { project, t } = useAnalysis()
  const { params, update } = useQualityAddress()
  const entity = (issue.scenario ?? issue.legacy)!
  const [editing, setEditing] = useState(() => memory.has(entity.id))
  if (!issue.can_save) memory.delete(entity.id)
  const issueSha = issue.scenario?.source_sha256
  const after = directoryCursor(params.get('history_cursor'))
  const before = params.get('history_before') === 'true'
  const result = useAnalysisRead(['workspace-retest-history', entity.id, issueSha, after, before], signal =>
    listWorkspaceRetests(project, entity.id, issueSha, { after, before }, signal))
  function choose(id: string, sha?: string) { update({ issue: entity.id, issue_sha: issueSha, retest: id, retest_sha: sha }, true) }
  function label(item: RetestEntry) {
    return `${item.repair_version} · ${item.recorded_at.slice(0, 16).replace('T', ' ')} · ${item.decision ? decisionText(item.decision, t) : t('未决', 'Undecided')}`
  }
  const activeRetest = result.data?.items.find(item => item.id === (params.get('retest') ?? result.data?.items[0]?.id))
  return <>
    {issue.scenario && <section className="quality-issue-source quality-rt-context">
      <div className="quality-rt-versions">
        <h2 className="quality-context-origin">{issue.scenario.source.original.case_id} · {t('原问题', 'Original problem')}</h2>
        <ArrowRight aria-hidden="true" />
        {picker}
      </div>
      <span className="quality-rt-match" title={`${issue.scenario.source.finding.id} · ${issue.scenario.source.finding.reason}`}>
        <ShieldCheck aria-hidden="true" />
        {activeRetest ? activeRetest.repair_version : issue.scenario.source.finding.id}
      </span>
      <span className="quality-rt-origin-link"><IssueOrigin issue={issue.scenario} /></span>
      {issue.can_save && <Button type="button" className="quality-rt-run" aria-expanded={editing} onClick={() => setEditing(!editing)}>
        <RotateCcw aria-hidden="true" />{t('保存局部复测', 'Save a local retest')}
      </Button>}
    </section>}
    {issue.legacy && <>
      <div className="quality-rt-context">{picker}</div>
      <LegacyIssueOrigin issue={issue.legacy} />
    </>}
    {editing && issue.scenario && issue.can_save && <RetestEditor issue={issue.scenario} memory={memory} accessChanged={accessChanged} saved={(id, sha) => {
      setEditing(false)
      choose(id, sha)
      void result.refetch()
    }} />}
    <AnalysisResult result={result}>{data => {
      const selected = params.get('retest') ?? data.items[0]?.id
      const sha = params.get('retest_sha') ?? data.items.find(item => item.id === selected)?.sha256 ?? undefined
      return <>
        {selected && <SelectedRetest issue={issue} id={selected} sha={sha} />}
        <details className="quality-list quality-fold quality-slim-disclosure" open={selected ? undefined : true}>
          <summary>{t('复测历史', 'Retest history')} <span>{data.total}</span></summary>
          {data.items.length ? <div className="quality-queue-items">{data.items.map(item => <button type="button"
            key={item.id} id={'quality-retest-' + item.id} aria-current={selected === item.id ? 'true' : undefined}
            className="quality-queue-item" onClick={() => choose(item.id, item.sha256 ?? undefined)}>
            <span>{label(item)}<code>{item.id}</code></span><ArrowRight aria-hidden="true" />
          </button>)}</div> : <p role="status">{t('尚无可见复测。', 'No visible retests.')}</p>}
          {(data.previous || data.next) && <AnalysisPager total={data.total} start={data.start} end={data.start + data.items.length - 1}
            previous={data.previous ? () => update({ history_cursor: directoryKey(data.previous!), history_before: 'true' }, true) : undefined}
            next={data.next ? () => update({ history_cursor: directoryKey(data.next!), history_before: undefined }, true) : undefined} />}
        </details>
      </>
    }}</AnalysisResult>
  </>
}

export function RetestWorkspace({ memory }: { memory: PendingRetests }) {
  const { project, t, language } = useAnalysis()
  const { params, update } = useQualityAddress()
  const { state } = useLocation()
  const kind = params.get('source')
  const filter: WorkspaceIssueFilter = {
    source: kind === 'report' || kind === 'diagnostic' || kind === 'comparison' ? kind : undefined,
    source_id: params.get('source_id'), source_sha: params.get('source_sha'), check: params.get('check'),
    variant: params.get('variant'), case_id: params.get('case_id'), round: positive(params.get('round')),
  }
  const after = directoryCursor(params.get('issue_cursor'))
  const before = params.get('issue_before') === 'true'
  const result = useAnalysisRead(['workspace-issues', filter, after, before], signal => listWorkspaceIssues(project, filter, { after, before }, signal))
  const paired = params.get('view') === 'pairs'
  return <section className="quality-retest">
    <header className="analysis-title quality-title analysis-head-inline">
      <div className="analysis-title-lead">
        <h1 data-quality-heading tabIndex={-1}>{t('问题复测', 'Retest')}</h1>
        <RunSegments items={[["overview", t('复测概览', 'Retest overview')], ['pairs', t('逐题对照', 'Compare questions')]]}
          label={t('复测视图', 'Retest view')} selected={paired ? 'pairs' : 'overview'} onChange={view => update({ view })} />
      </div>
      <div className="quality-head-actions">
        {state?.analysisReturn && <AnalysisBack className="analysis-btn-outline" fallback={humanReviewHref(project)} label={t('返回来源', 'Back to source')} />}
        <Link className="analysis-btn-outline" to={workspaceHref(humanReviewHref(project), language)}>
          <ArrowLeft aria-hidden="true" />{t('人工复核', 'Review')}
        </Link>
      </div>
    </header>
    <AnalysisResult result={result}>{data => {
      const issue = params.get('issue') ?? data.items[0]?.id
      const row = data.items.find(item => item.id === issue)
      const sha = params.get('issue_sha') ?? row?.source_sha256 ?? undefined
      const issueOptions = data.items.map(item => [
        item.id,
        `${item.case_id ?? item.id.slice(0, 8)} · ${item.kind === 'legacy' ? t('历史实验', 'Legacy experiment') : item.reference_kind}`,
      ] as const)
      const picker = <>
        {data.items.length ? <Choice
          label={t('选择已登记问题', 'Select registered problem')}
          items={issueOptions}
          value={issue ?? ''}
          onChange={chosenId => {
            const chosen = data.items.find(item => item.id === chosenId)
            if (!chosen) return
            update({ issue: chosen.id, issue_sha: chosen.source_sha256 ?? undefined,
              retest: undefined, retest_sha: undefined, history_cursor: undefined, history_before: undefined }, true)
          }}
        /> : <span role="status">{t('当前范围没有已登记问题。', 'No registered problems in this scope.')}</span>}
        {filter.source && <Button type="button" variant="outline" onClick={() => update({ source: undefined, source_id: undefined,
          source_sha: undefined, check: undefined, variant: undefined, case_id: undefined, round: undefined, issue: undefined,
          issue_sha: undefined, retest: undefined, retest_sha: undefined, issue_cursor: undefined, issue_before: undefined })}>
          {t('打开全部授权问题', 'Show all authorized problems')}</Button>}
        {(data.previous || data.next) && <AnalysisPager total={data.total} start={data.start} end={data.start + data.items.length - 1}
          previous={data.previous ? () => update({ issue_cursor: directoryKey(data.previous!), issue_before: 'true' }, true) : undefined}
          next={data.next ? () => update({ issue_cursor: directoryKey(data.next!), issue_before: undefined }, true) : undefined} />}
      </>
      return issue && (!filter.source || row)
        ? <IssueWorkspace key={issue} id={issue} sourceSha={sha} memory={memory} picker={picker} />
        : <div className="quality-rt-context">{picker}</div>
    }}</AnalysisResult>
  </section>
}

