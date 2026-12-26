import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  ClipboardCheck,
  Clock3,
  EyeOff,
  FileSearch,
  GitCompareArrows,
  Info,
  Layers,
  LockKeyhole,
  RefreshCw,
  Scale,
  ShieldCheck,
  TriangleAlert,
  Users,
  X,
} from 'lucide-react'
import { Dialog } from 'radix-ui'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  adjudicateCalibrationSample,
  browserSessionRevision,
  castCalibrationVote,
  freezeCalibration,
  listBlindCalibrationSamples,
  listCalibrations,
  listScenarioVersions,
  ProjectRequestError,
  readCalibration,
  validateCalibrationHoldout,
  type BlindReviewSample,
  type CalibrationCounts,
  type CalibrationDetail,
  type CalibrationSummary,
  type SampleReview,
} from '@/api/client'
import { Button } from '@/components/ui/button'
import { Choice } from '@/components/ui/choice'
import {
  calibrationAgreementDeltaPp,
  calibrationAgreementMetrics,
  calibrationPieStops,
  formatAgreementPercent,
  pendingDisagreements,
  shortCalibrationCode,
} from './calibrationModel'
import { RunSegments } from './ProjectRunBoard'
import { calibrationHref } from './shared'
import { workspaceHref, workspaceText, type WorkspaceLanguage } from './workspaceNavigation'
import type { WorkspaceProjects } from './workspaceProjects'
import './project-runs.css'
import './calibration-workspace.css'

type CalibrationRouteProps = {
  project: string
  calibrationId?: string
  language: WorkspaceLanguage
  access: WorkspaceProjects
  memberOfProject: boolean
}

type VoteVerdict = 'passed' | 'failed' | 'pending'
type ModalKind = '' | 'evidence' | 'sample' | 'adjudicate' | 'freeze'

function shortSubjectId(value: string | null | undefined): string {
  if (!value) return '—'
  return value.length > 16 ? value.slice(0, 12) + '…' : value
}

function verdictLabel(verdict: string | null | undefined, t: (zh: string, en: string) => string): string {
  if (verdict === 'passed') return t('通过', 'Pass')
  if (verdict === 'failed') return t('未通过', 'Fail')
  if (verdict === 'pending') return t('待判', 'Pending')
  return '—'
}

function phaseLabel(phase: CalibrationSummary['phase'], t: (zh: string, en: string) => string): string {
  if (phase === 'validated') return t('留出已验证', 'Holdout validated')
  if (phase === 'frozen') return t('标准已冻结', 'Standard frozen')
  return t('校准中', 'In calibration')
}

function errorMessage(error: unknown, t: (zh: string, en: string) => string): string {
  if (error instanceof ProjectRequestError) {
    if (error.detail) return error.detail
    if (error.status === 403) return t('当前账号无权执行该操作。', 'Your account is not permitted to perform this action.')
    if (error.status === 404) return t('记录不存在或当前账号无权访问。', 'The record does not exist or access is denied.')
    if (error.status === 409) return t('当前校准状态不允许此操作，请刷新核对。', 'The current calibration state does not permit this action.')
  }
  return t('请求失败，请检查服务连接后重试。', 'Request failed. Please retry.')
}

function CalibrationPopup({
  title,
  open,
  onClose,
  t,
  children,
}: {
  title: string
  open: boolean
  onClose: () => void
  t: (zh: string, en: string) => string
  children: React.ReactNode
}) {
  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="workspace-overlay" />
        <Dialog.Content className="workspace-popup" aria-describedby={undefined}>
          <header>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="workspace-icon" aria-label={t('关闭', 'Close')}>
                <X aria-hidden="true" />
              </button>
            </Dialog.Close>
          </header>
          <div className="cal14-dialog">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function CalibrationChartCard({
  before,
  after,
  baselineLabel,
  candidateLabel,
  t,
  onOpenComparison,
}: {
  before: CalibrationCounts | null | undefined
  after: CalibrationCounts | null | undefined
  baselineLabel: string
  candidateLabel: string | null
  t: (zh: string, en: string) => string
  onOpenComparison?: () => void
}) {
  const [chartMode, setChartMode] = useState<'bars' | 'pie'>('bars')
  const hasCandidate = Boolean(after && candidateLabel)
  const [activeSide, setActiveSide] = useState<'baseline' | 'candidate'>(hasCandidate ? 'candidate' : 'baseline')
  const [activeSlice, setActiveSlice] = useState<0 | 1 | 2>(0)
  const effectiveSide = hasCandidate ? activeSide : 'baseline'
  const baseMetrics = calibrationAgreementMetrics(before)
  const candMetrics = calibrationAgreementMetrics(after)
  const current = effectiveSide === 'candidate' && hasCandidate ? candMetrics : baseMetrics
  const deltaPp = calibrationAgreementDeltaPp(before, after)
  const noData = t('无可判样本', 'No comparable data')
  const pieGradient = calibrationPieStops(current)

  const sliceMeta = [
    { label: t('一致', 'Agree'), title: t('与专家一致', 'Agreement'), count: current.agreed, tone: 'tone-good', Icon: CircleCheck },
    { label: t('漏判', 'Miss'), title: t('漏判占比', 'Missed errors'), count: current.missed, tone: 'tone-bad', Icon: CircleX },
    { label: t('误报', 'False alarm'), title: t('误报占比', 'False alarms'), count: current.falsePositive, tone: 'tone-warn', Icon: TriangleAlert },
  ] as const
  const readoutPart = chartMode === 'bars' ? 0 : activeSlice
  const readoutItem = sliceMeta[readoutPart]
  const readoutRate = current.compared > 0 ? (readoutItem.count / current.compared) * 100 : null

  return (
    <section className="cal14-card" aria-label={t('校准集表现', 'Calibration set performance')}>
      <div className="cal14-row">
        <h2>
          <ChartNoAxesColumn aria-hidden="true" />
          {t('校准集表现', 'Calibration set')}
        </h2>
        <RunSegments
          label={t('图表视图', 'Chart view')}
          items={[
            ['bars', t('柱状图', 'Bars')],
            ['pie', t('饼图', 'Pie')],
          ]}
          selected={chartMode}
          onChange={setChartMode}
        />
      </div>

      <div className="cal14-row">
        {hasCandidate && candidateLabel ? (
          <RunSegments
            label={t('标准版本', 'Standard version')}
            items={[
              ['baseline', baselineLabel],
              ['candidate', candidateLabel],
            ]}
            selected={effectiveSide}
            onChange={setActiveSide}
          />
        ) : (
          <span className="cal14-chip">{baselineLabel}</span>
        )}
        <small>
          {t(
            `${current.total} 份样本 · ${current.pending} 份待判`,
            `${current.total} samples · ${current.pending} pending`,
          )}
        </small>
      </div>

      <div className="cal14-chart-stage kei-panel-enter" key={chartMode + ':' + effectiveSide}>
        {chartMode === 'bars' ? (
          <div className="cal14-bars" role="group" aria-label={t('与专家一致率对比', 'Agreement comparison')}>
            <div className="cal14-bar-axis" aria-hidden="true">
              {[100, 75, 50, 25, 0].map(mark => <span key={mark}>{mark}%</span>)}
            </div>
            {(
              [
                ['baseline', baselineLabel, baseMetrics],
                ...(hasCandidate && candidateLabel ? ([['candidate', candidateLabel, candMetrics]] as const) : []),
              ] as const
            ).map(([sideKey, label, metrics]) => (
              <button
                key={sideKey}
                type="button"
                className="cal14-bar-btn"
                aria-pressed={effectiveSide === sideKey}
                aria-label={`${label} · ${formatAgreementPercent(metrics.ratePercent, noData)} (${metrics.agreed}/${metrics.compared})`}
                onClick={() => setActiveSide(sideKey)}
              >
                <span className="cal14-bar-col">
                  <b style={{ '--bar-h': `${metrics.ratePercent ?? 0}%` } as CSSProperties}>
                    {formatAgreementPercent(metrics.ratePercent, t('—', '—'))}
                  </b>
                  {metrics.ratePercent !== null && metrics.ratePercent > 0 && (
                    <i style={{ height: `${metrics.ratePercent}%` }} />
                  )}
                </span>
                <span>{label}</span>
              </button>
            ))}
          </div>
        ) : pieGradient ? (
          <figure
            className="cal14-pie"
            role="img"
            aria-label={`${t('一致', 'Agree')} ${current.agreed}, ${t('漏判', 'Miss')} ${current.missed}, ${t('误报', 'False alarm')} ${current.falsePositive}`}
            style={{ '--cal-pie': pieGradient } as CSSProperties}
          />
        ) : (
          <p role="status">{noData}</p>
        )}

        <div className={'cal14-readout ' + readoutItem.tone} aria-live="polite">
          <small>
            {(effectiveSide === 'candidate' && candidateLabel ? candidateLabel : baselineLabel)} · {readoutItem.title}
          </small>
          <strong>{formatAgreementPercent(readoutRate, noData)}</strong>
          <div>
            {current.compared > 0
              ? `${readoutItem.count} / ${current.compared} ${t('份可判样本', 'comparable')}`
              : t('尚无双方可判样本', 'No comparable verdicts yet')}
          </div>
          {readoutPart === 0 && effectiveSide === 'candidate' && deltaPp !== null && (
            <b>
              <ArrowUpRight aria-hidden="true" />
              {t(
                `较 ${baselineLabel} ${deltaPp >= 0 ? '+' : ''}${deltaPp} 个百分点`,
                `${deltaPp >= 0 ? '+' : ''}${deltaPp} pp vs. ${baselineLabel}`,
              )}
            </b>
          )}
        </div>
      </div>

      <div className="cal14-totals">
        {sliceMeta.map((item, idx) => {
          const Icon = item.Icon
          const index = idx as 0 | 1 | 2
          return (
            <button
              key={item.label}
              type="button"
              className={`${item.tone}${chartMode === 'pie' && activeSlice === index ? ' is-active' : ''}`}
              onClick={() => {
                setActiveSlice(index)
                setChartMode('pie')
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Icon aria-hidden="true" />
                {item.label}
              </span>
              <strong>{item.count}</strong>
            </button>
          )
        })}
      </div>

      <div className="cal14-footer">
        <small>
          {current.compared > 0
            ? t(`仅统计双方可判的 ${current.compared} 份样本`, `Based on ${current.compared} comparable samples`)
            : t('双方可判样本为 0，不推算一致率', 'Zero comparable samples; rate is not inferred')}
        </small>
        {onOpenComparison && (
          <button type="button" className="analysis-link" onClick={onOpenComparison}>
            {t('判定对照', 'Comparison')}
            <ChevronRight aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  )
}

function BlindReviewSection({
  project,
  calibrationId,
  accessProof,
  t,
  onBack,
  showBack,
}: {
  project: string
  calibrationId: string
  accessProof: number
  t: (zh: string, en: string) => string
  onBack?: () => void
  showBack: boolean
}) {
  const queryClient = useQueryClient()
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [drafts, setDrafts] = useState<Record<string, { verdict: VoteVerdict | ''; basis: string }>>({})
  const [formError, setFormError] = useState('')
  const basisRef = useRef<HTMLTextAreaElement>(null)

  const blindSessionRevision = browserSessionRevision() ?? ''
  const blindQuery = useQuery({
    queryKey: ['calibration-blind', project, calibrationId, accessProof, blindSessionRevision],
    queryFn: async ({ signal }) => {
      const rev = browserSessionRevision()
      const data = await listBlindCalibrationSamples(project, calibrationId, signal)
      signal.throwIfAborted()
      if (rev !== browserSessionRevision()) throw new ProjectRequestError(401)
      return data
    },
    retry: false,
    staleTime: 0,
    gcTime: 30_000,
    refetchOnMount: 'always',
  })

  const voteMutation = useMutation({
    mutationFn: ({ sampleId, verdict, basis }: { sampleId: string; verdict: VoteVerdict; basis: string }) =>
      castCalibrationVote(project, calibrationId, sampleId, { verdict, basis, source: 'expert' }),
    onSuccess: async () => {
      setFormError('')
      await queryClient.invalidateQueries({ queryKey: ['calibration-blind', project, calibrationId] })
      await queryClient.invalidateQueries({ queryKey: ['calibrations-directory', project] })
    },
    onError: error => {
      setFormError(errorMessage(error, t))
    },
  })

  if (!blindQuery.data && (blindQuery.isPending || blindQuery.isFetching)) {
    return <p role="status" className="cal14-notice kei-delayed-status">{t('正在读取盲评样本…', 'Loading blind review samples…')}</p>
  }
  if (blindQuery.isError) {
    return (
      <div className="cal14-card">
        <div className="cal14-notice is-error" role="alert">
          <TriangleAlert aria-hidden="true" />
          <span>{errorMessage(blindQuery.error, t)}</span>
        </div>
        <div className="cal14-actions">
          <Button type="button" variant="outline" onClick={() => void blindQuery.refetch()}>
            <RefreshCw aria-hidden="true" />
            {t('重试读取', 'Retry')}
          </Button>
          {showBack && onBack && (
            <Button type="button" variant="outline" onClick={onBack}>
              <ArrowLeft aria-hidden="true" />
              {t('返回概览', 'Back to overview')}
            </Button>
          )}
        </div>
      </div>
    )
  }

  const samples: BlindReviewSample[] = blindQuery.data
  if (samples.length === 0) {
    return (
      <section className="cal14-card">
        <div className="cal14-notice" role="status">
          <FileSearch aria-hidden="true" />
          <span>{t('当前暂无开放盲评的样本。待校准维护人登记样本或冻结标准后将出现在此列表。', 'No blind review samples are currently open.')}</span>
        </div>
      </section>
    )
  }

  const safeIndex = Math.min(selectedIndex, samples.length - 1)
  const current = samples[safeIndex]
  const votedCount = samples.filter(item => item.my_vote !== null).length
  const draft = drafts[current.id] ?? { verdict: '', basis: '' }

  function updateDraft(patch: Partial<{ verdict: VoteVerdict | ''; basis: string }>) {
    setDrafts(prev => ({ ...prev, [current.id]: { ...draft, ...patch } }))
    setFormError('')
  }

  function handleSubmitVote() {
    if (!draft.verdict || !draft.basis.trim()) {
      setFormError(t('请选择判定结论并填写依据后再提交。', 'Choose a verdict and enter a reason before submitting.'))
      if (draft.verdict) basisRef.current?.focus()
      return
    }
    voteMutation.mutate({ sampleId: current.id, verdict: draft.verdict, basis: draft.basis.trim() })
  }

  return (
    <div className="cal14-blind-grid">
      <section className="cal14-card" aria-label={t('待评样本材料', 'Blind sample evidence')}>
        <div className="cal14-row">
          <h3>
            <FileSearch aria-hidden="true" />
            {current.purpose === 'holdout' ? t('独立留出样本', 'Holdout sample') : t('校准样本', 'Calibration sample')}
            {' · '}
            <code>{current.id.slice(0, 8)}</code>
          </h3>
          <div className="cal14-flip">
            <button
              type="button"
              aria-label={t('上一份', 'Previous sample')}
              disabled={safeIndex <= 0}
              onClick={() => { setSelectedIndex(safeIndex - 1); setFormError('') }}
            >
              <ChevronLeft aria-hidden="true" />
            </button>
            <span>{safeIndex + 1} / {samples.length}</span>
            <button
              type="button"
              aria-label={t('下一份', 'Next sample')}
              disabled={safeIndex >= samples.length - 1}
              onClick={() => { setSelectedIndex(safeIndex + 1); setFormError('') }}
            >
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="cal14-chip">
          <EyeOff aria-hidden="true" />
          {t('独立盲评 · 不显示机器判定与他人投票', 'Blind mode · Machine verdicts and peer votes hidden')}
        </div>

        <h2>{current.evidence.question}</h2>

        <div className="cal14-answer">
          <small>{t('助手回答', 'Assistant answer')}</small>
          <p>
            {current.evidence.actual_answer?.text
              ?? t('本次运行未记录文本回答。', 'No text answer was recorded for this run.')}
          </p>
        </div>

        <div className="cal14-source">
          <h3>
            <BookOpen aria-hidden="true" />
            {t('执行覆盖与轨迹步骤', 'Execution coverage & trace steps')}
          </h3>
          <small>
            {t(
              `判定目标：${current.evidence.target} · 运行状态：${current.evidence.run_status} · 覆盖：${current.evidence.coverage}`,
              `Target: ${current.evidence.target} · Status: ${current.evidence.run_status} · Coverage: ${current.evidence.coverage}`,
            )}
          </small>
          {current.evidence.steps.length > 0 ? (
            <ul className="cal14-steps">
              {current.evidence.steps.map(step => (
                <li key={step.id}>
                  <strong>{step.action ?? step.id}</strong>
                  <span>{step.kind} · {step.status}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t('此样本未采集内部步骤，请结合回答与覆盖状态独立判断。', 'No internal steps captured; judge from answer and coverage.')}</p>
          )}
        </div>

        <small>
          {t('核对金额、单位、范围或执行步骤；缺少必要依据时选“待判”。', 'Verify figures, units, scope, or steps. Choose Pending when evidence is insufficient.')}
        </small>
      </section>

      <section className="cal14-card" aria-label={t('我的盲评投票', 'My blind vote')}>
        {current.my_vote ? (
          <>
            <h2>
              <CircleCheck aria-hidden="true" />
              {t('已提交盲评', 'Vote submitted')} · {verdictLabel(current.my_vote.ballot.verdict, t)}
            </h2>
            <p>{current.my_vote.ballot.basis}</p>
            <small>{t('投票落库后不可覆盖，保证独立留痕。', 'Submitted votes are immutable to preserve blind independence.')}</small>
            {safeIndex < samples.length - 1 && (
              <Button type="button" onClick={() => setSelectedIndex(safeIndex + 1)}>
                {t('查看下一份样本', 'Next sample')}
                <ArrowRight aria-hidden="true" />
              </Button>
            )}
          </>
        ) : !current.voting_open ? (
          <div className="cal14-notice is-warn" role="status">
            <LockKeyhole aria-hidden="true" />
            <span>{t('该批次评审已关闭，当前样本为只读状态。', 'Voting for this cohort is closed.')}</span>
          </div>
        ) : (
          <div className="cal14-ballot">
            <h2>
              <Scale aria-hidden="true" />
              {t('我的独立判断', 'My verdict')}
            </h2>
            <div className="cal14-vote-group" role="group" aria-label={t('选择结论', 'Select verdict')}>
              {(
                [
                  ['passed', t('通过', 'Pass')],
                  ['failed', t('未通过', 'Fail')],
                  ['pending', t('待判', 'Pending')],
                ] as const
              ).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  data-verdict={code}
                  aria-pressed={draft.verdict === code}
                  onClick={() => updateDraft({ verdict: code })}
                >
                  {label}
                </button>
              ))}
            </div>
            <label>
              {t('判定依据', 'Reason')}
              <textarea
                ref={basisRef}
                rows={4}
                value={draft.basis}
                onChange={e => updateDraft({ basis: e.target.value })}
                placeholder={t('引用回答或步骤事实，说明独立判断理由…', 'Cite answer or trace facts to justify your verdict…')}
              />
            </label>
            {formError && <p className="cal14-notice is-error" role="alert">{formError}</p>}
            <Button type="button" disabled={voteMutation.isPending} onClick={handleSubmitVote}>
              <ClipboardCheck aria-hidden="true" />
              {voteMutation.isPending ? t('正在提交…', 'Submitting…') : t('提交盲评', 'Submit vote')}
            </Button>
          </div>
        )}

        <div className="cal14-footer">
          <small>{t('我的盲评进度', 'My progress')} · {votedCount} / {samples.length}</small>
          <small>{t('提交后只读', 'Read-only after voting')}</small>
        </div>
      </section>
    </div>
  )
}

export function CalibrationWorkspace({
  project,
  calibrationId,
  language,
  access,
  memberOfProject,
}: CalibrationRouteProps) {
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const queryClient = useQueryClient()
  const currentAccess = useRef(access)
  useLayoutEffect(() => { currentAccess.current = access }, [access])

  const viewParam = params.get('view')
  const [previewVersion, setPreviewVersion] = useState<number | undefined>(undefined)
  const [modal, setModal] = useState<ModalKind>('')
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null)
  const [adjudicateVerdict, setAdjudicateVerdict] = useState<VoteVerdict | ''>('')
  const [adjudicateBasis, setAdjudicateBasis] = useState('')
  const [freezeCandidate, setFreezeCandidate] = useState<number | ''>('')
  const [freezeBasis, setFreezeBasis] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')

  useEffect(() => {
    setPreviewVersion(undefined)
    setModal('')
    setSelectedSampleId(null)
    setActionError('')
    setActionSuccess('')
  }, [project, calibrationId])

  const sessionRevision = browserSessionRevision() ?? ''
  const directoryQuery = useQuery({
    queryKey: ['calibrations-directory', project, access.proof, memberOfProject, sessionRevision],
    queryFn: async ({ signal }) => {
      const rev = browserSessionRevision()
      const data = memberOfProject
        ? await currentAccess.current.readAuthorizedProject(project, signal, () => listCalibrations(project, signal))
        : await listCalibrations(project, signal)
      signal.throwIfAborted()
      if (rev !== browserSessionRevision()) throw new ProjectRequestError(401)
      return data
    },
    retry: false,
    staleTime: 0,
    gcTime: 30_000,
    refetchOnMount: 'always',
  })

  const studies = directoryQuery.data ?? []
  const activeSummary: CalibrationSummary | undefined = calibrationId
    ? studies.find(item => item.id === calibrationId)
    : studies[0]

  const detailQuery = useQuery({
    queryKey: ['calibration-detail', project, activeSummary?.id, previewVersion, access.proof, sessionRevision],
    enabled: Boolean(activeSummary?.can_view_detail),
    queryFn: ({ signal }) =>
      currentAccess.current.readAuthorizedProject(project, signal, () =>
        readCalibration(project, activeSummary!.id, previewVersion, signal),
      ),
    placeholderData: (previousData, previousQuery) => {
      if (!previousQuery || previousQuery.state.status !== 'success') return undefined
      const [kind, prevProject, prevId, , prevProof, prevRev] = previousQuery.queryKey
      if (
        kind !== 'calibration-detail' ||
        prevProject !== project ||
        prevId !== activeSummary?.id ||
        prevProof !== currentAccess.current.proof ||
        prevRev !== (browserSessionRevision() ?? '') ||
        !currentAccess.current.canReadProjectNow(project)
      ) {
        return undefined
      }
      return previousData
    },
    retry: false,
    staleTime: 0,
    gcTime: 30_000,
    refetchOnMount: 'always',
  })

  const scenarioVersionsQuery = useQuery({
    queryKey: ['calibration-scenario-versions', project, activeSummary?.baseline?.scenario_id],
    enabled: Boolean(activeSummary?.can_view_detail && activeSummary.baseline?.scenario_id && activeSummary.phase === 'calibrating'),
    queryFn: ({ signal }) => listScenarioVersions(project, activeSummary!.baseline!.scenario_id, signal),
    retry: false,
    staleTime: 30_000,
  })

  const adjudicateMutation = useMutation({
    mutationFn: ({ sampleId, verdict, basis }: { sampleId: string; verdict: VoteVerdict; basis: string }) =>
      adjudicateCalibrationSample(project, activeSummary!.id, sampleId, { verdict, basis }),
    onSuccess: async () => {
      setModal('')
      setAdjudicateVerdict('')
      setAdjudicateBasis('')
      setActionError('')
      setActionSuccess(t('仲裁结论已保存并落库。', 'Adjudication saved.'))
      await queryClient.invalidateQueries({ queryKey: ['calibration-detail', project, activeSummary?.id] })
      await queryClient.invalidateQueries({ queryKey: ['calibrations-directory', project] })
    },
    onError: error => setActionError(errorMessage(error, t)),
  })

  const freezeMutation = useMutation({
    mutationFn: ({ candidateVersion, basis }: { candidateVersion: number; basis: string }) =>
      freezeCalibration(project, activeSummary!.id, { candidate_version: candidateVersion, basis }),
    onSuccess: async () => {
      setModal('')
      setPreviewVersion(undefined)
      setFreezeBasis('')
      setActionError('')
      setActionSuccess(t('校准标准已冻结，留出验证现已开放。', 'Standard frozen. Holdout validation is now open.'))
      await queryClient.invalidateQueries({ queryKey: ['calibration-detail', project, activeSummary?.id] })
      await queryClient.invalidateQueries({ queryKey: ['calibrations-directory', project] })
    },
    onError: error => setActionError(errorMessage(error, t)),
  })

  const validateMutation = useMutation({
    mutationFn: () => validateCalibrationHoldout(project, activeSummary!.id),
    onSuccess: async () => {
      setActionError('')
      setActionSuccess(t('独立留出验证已完成并永久保存。', 'Independent holdout validation completed and persisted.'))
      await queryClient.invalidateQueries({ queryKey: ['calibration-detail', project, activeSummary?.id] })
      await queryClient.invalidateQueries({ queryKey: ['calibrations-directory', project] })
    },
    onError: error => setActionError(errorMessage(error, t)),
  })

  function setView(next: 'overview' | 'comparison' | 'blind') {
    const updated = new URLSearchParams(params)
    if (next === 'overview') updated.delete('view')
    else updated.set('view', next)
    setParams(updated, { replace: true })
  }

  function selectStudy(id: string) {
    setPreviewVersion(undefined)
    void navigate(workspaceHref(calibrationHref(project, id), language))
  }

  if (!directoryQuery.data && (directoryQuery.isPending || directoryQuery.isFetching)) {
    return (
      <section className="cal14-page" lang={language === 'en' ? 'en' : 'zh-CN'}>
        <header className="cal14-row"><h1>{t('评分器校准', 'Calibration')}</h1></header>
        <p role="status" className="cal14-notice kei-delayed-status">{t('正在读取项目校准目录…', 'Loading project calibrations…')}</p>
      </section>
    )
  }

  if (directoryQuery.isError) {
    const denied = directoryQuery.error instanceof ProjectRequestError && [401, 403, 404].includes(directoryQuery.error.status)
    return (
      <section className="cal14-page" lang={language === 'en' ? 'en' : 'zh-CN'}>
        <header className="cal14-row"><h1>{t('评分器校准', 'Calibration')}</h1></header>
        <div className="cal14-card">
          <div className="cal14-notice is-error" role="alert">
            <TriangleAlert aria-hidden="true" />
            <span>
              {denied
                ? t('项目不存在，或当前账号无权访问此项目的校准记录。', 'Project not found or your account cannot access its calibrations.')
                : errorMessage(directoryQuery.error, t)}
            </span>
          </div>
          <div className="cal14-actions">
            <Button type="button" variant="outline" onClick={() => void directoryQuery.refetch()}>
              <RefreshCw aria-hidden="true" />
              {t('重试读取', 'Retry')}
            </Button>
            <Link className="analysis-link" to={workspaceHref('/portal', language)}>
              {t('返回工作区', 'Back to workspace')}
            </Link>
          </div>
        </div>
      </section>
    )
  }

  if (studies.length === 0) {
    return (
      <section className="cal14-page" lang={language === 'en' ? 'en' : 'zh-CN'}>
        <header className="cal14-row"><h1>{t('评分器校准', 'Calibration')}</h1></header>
        <section className="cal14-card">
          <div className="cal14-notice" role="status">
            <FileSearch aria-hidden="true" />
            <span>
              {t(
                '当前项目暂无评分器校准记录。创建校准研究并登记样本后，将在此展示校准对照、专家盲评与独立留出验证。',
                'No calibration studies exist in this project yet. Once a study is created, comparison, blind review, and holdout validation appear here.',
              )}
            </span>
          </div>
        </section>
      </section>
    )
  }

  if (!activeSummary) {
    return (
      <section className="cal14-page" lang={language === 'en' ? 'en' : 'zh-CN'}>
        <header className="cal14-row"><h1>{t('评分器校准', 'Calibration')}</h1></header>
        <section className="cal14-card">
          <div className="cal14-notice is-warn" role="alert">
            <TriangleAlert aria-hidden="true" />
            <span>{t('指定的校准记录不存在或不在当前账号可见范围内。', 'The requested calibration study was not found or is outside your access scope.')}</span>
          </div>
          <Button type="button" variant="outline" onClick={() => selectStudy(studies[0].id)}>
            {t('查看最新校准记录', 'Open latest study')}
          </Button>
        </section>
      </section>
    )
  }

  // Dedicated blind reviewer mode: strictly no machine verdicts or project metadata
  if (activeSummary.access_role === 'reviewer') {
    return (
      <section className="cal14-page" lang={language === 'en' ? 'en' : 'zh-CN'}>
        <header className="cal14-row">
          <h1>{t('专家盲评', 'Blind review')}</h1>
          <div className="cal14-actions">
            {studies.length > 1 && (
              <Choice
                label={t('选择校准记录', 'Select calibration study')}
                value={activeSummary.id}
                items={studies.map(study => [
                  study.id,
                  `${shortCalibrationCode(study.id)} · ${phaseLabel(study.phase, t)}`,
                ] as const)}
                onChange={selectStudy}
              />
            )}
          </div>
        </header>
        <div className="cal14-row cal14-context">
          <h3>
            {shortCalibrationCode(activeSummary.id)}
            <small>{phaseLabel(activeSummary.phase, t)}</small>
          </h3>
          <span className="cal14-chip">
            <EyeOff aria-hidden="true" />
            {t('独立盲评账号 · 不展示机器判定', 'Blind reviewer · Machine verdicts hidden')}
          </span>
        </div>
        <BlindReviewSection
          project={project}
          calibrationId={activeSummary.id}
          accessProof={access.proof}
          t={t}
          showBack={false}
        />
      </section>
    )
  }

  const detail: CalibrationDetail | undefined = detailQuery.data
  const activeView: 'overview' | 'comparison' =
    viewParam === 'comparison' && activeSummary.can_view_detail ? 'comparison' : 'overview'

  const calSamples = detail?.samples.filter(item => item.sample.registration.purpose === 'calibration') ?? []
  const holdoutSamples = detail?.samples.filter(item => item.sample.registration.purpose === 'holdout') ?? []
  const reviewerCount = detail?.header.setup.reviewers.length ?? activeSummary.reviewer_count
  const calDisagreements = detail ? pendingDisagreements(calSamples, reviewerCount) : []
  const holdDisagreements = detail ? pendingDisagreements(holdoutSamples, reviewerCount) : []
  const activeDisagreements = activeSummary.phase === 'frozen' ? holdDisagreements : calDisagreements

  const activeComparison = detail?.frozen?.comparison ?? detail?.preview ?? null
  const baselineVersionLabel = activeSummary.baseline ? `v${activeSummary.baseline.version}` : t('基准版', 'Base')
  const candidateVersionLabel = activeComparison
    ? `v${activeComparison.candidate.version}`
    : activeSummary.candidate
      ? `v${activeSummary.candidate.version}`
      : null

  const chartBefore = activeComparison?.before ?? activeSummary.calibration_before
  const chartAfter = activeComparison?.after ?? activeSummary.calibration_after

  const calTotal = activeSummary.calibration_sample_count ?? 0
  const calResolved = activeSummary.calibration_resolved_count ?? 0
  const holdTotal = activeSummary.holdout_sample_count
  const holdResolved = activeSummary.holdout_resolved_count
  const validationMetrics = detail?.validation
    ? calibrationAgreementMetrics(detail.validation.comparison.after)
    : activeSummary.validation_after
      ? calibrationAgreementMetrics(activeSummary.validation_after)
      : null

  const candidateOptions = (scenarioVersionsQuery.data ?? []).filter(
    item => activeSummary.baseline && item.version !== activeSummary.baseline.version,
  )

  const selectedSample: SampleReview | undefined = selectedSampleId
    ? detail?.samples.find(item => item.sample.id === selectedSampleId)
    : undefined
  const selectedComparisonCase = selectedSampleId && activeComparison
    ? activeComparison.cases.find(item => item.sample_id === selectedSampleId)
    : undefined

  function openAdjudicate(sample: SampleReview) {
    setSelectedSampleId(sample.sample.id)
    setAdjudicateVerdict('')
    setAdjudicateBasis('')
    setActionError('')
    setModal('adjudicate')
  }

  function openFreeze() {
    setFreezeCandidate(previewVersion ?? candidateOptions[0]?.version ?? '')
    setFreezeBasis('')
    setActionError('')
    setModal('freeze')
  }

  return (
    <section className="cal14-page" lang={language === 'en' ? 'en' : 'zh-CN'}>
      <header className="cal14-row">
        <h1>{t('评分器校准', 'Calibration')}</h1>
        {activeSummary.can_view_detail && (
          <RunSegments
            label={t('校准视图', 'Calibration view')}
            items={[
              ['overview', t('验证概览', 'Overview')],
              ['comparison', t('判定对照', 'Comparison')],
            ]}
            selected={activeView}
            onChange={setView}
          />
        )}
        <div className="cal14-actions">
          <Choice
            label={t('选择校准记录', 'Select calibration study')}
            value={activeSummary.id}
            align="end"
            items={studies.map(study => [
              study.id,
              `${shortCalibrationCode(study.id)} · ${study.baseline?.suite_id ?? study.project_id} · ${phaseLabel(study.phase, t)}`,
            ] as const)}
            onChange={selectStudy}
          />
          {activeSummary.can_view_detail && activeSummary.phase === 'calibrating' && candidateOptions.length > 0 && (
            <Choice
              label={t('预览候选标准版本', 'Preview candidate standard version')}
              value={previewVersion === undefined ? '' : String(previewVersion)}
              align="end"
              items={[
                ['', t('不预览候选版本', 'No candidate preview')] as const,
                ...candidateOptions.map(ver => [
                  String(ver.version),
                  t(`预览候选 v${ver.version}`, `Preview candidate v${ver.version}`),
                ] as const),
              ]}
              onChange={value => setPreviewVersion(value ? Number(value) : undefined)}
            />
          )}
        </div>
      </header>

      <div className="cal14-row cal14-context">
        <h3>
          {activeSummary.baseline
            ? `${activeSummary.baseline.suite_id} · ${activeSummary.baseline.rule_id}`
            : project}
          <small>{shortCalibrationCode(activeSummary.id)}</small>
        </h3>
        <div className="cal14-ver">
          <span>{baselineVersionLabel}</span>
          {candidateVersionLabel && (
            <>
              <ArrowRight aria-hidden="true" />
              <b>{candidateVersionLabel}</b>
            </>
          )}
          <span className={'cal14-chip ' + (activeSummary.phase === 'validated' ? 'tone-good' : activeSummary.phase === 'frozen' ? '' : 'tone-warn')}>
            <LockKeyhole aria-hidden="true" />
            {phaseLabel(activeSummary.phase, t)}
          </span>
        </div>
        <button type="button" className="analysis-link cal14-criteria-btn" onClick={() => setModal('evidence')}>
          <Info aria-hidden="true" />
          {t('验证依据', 'Evidence')}
        </button>
      </div>

      {activeSummary.restricted_reason && (
        <div className="cal14-notice is-warn" role="status">
          <LockKeyhole aria-hidden="true" />
          <span>{activeSummary.restricted_reason}</span>
        </div>
      )}
      {actionSuccess && (
        <div className="cal14-notice" role="status">
          <CircleCheck aria-hidden="true" />
          <span>{actionSuccess}</span>
        </div>
      )}
      {actionError && (
        <div className="cal14-notice is-error" role="alert">
          <TriangleAlert aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {activeSummary.can_view_detail && detailQuery.isError && (
        <div className="cal14-card">
          <div className="cal14-notice is-error" role="alert">
            <TriangleAlert aria-hidden="true" />
            <span>{errorMessage(detailQuery.error, t)}</span>
          </div>
          <Button type="button" variant="outline" onClick={() => void detailQuery.refetch()}>
            <RefreshCw aria-hidden="true" />
            {t('重试读取详情', 'Retry loading detail')}
          </Button>
        </div>
      )}

      {activeView === 'overview' ? (
        <div key={activeSummary.id + ':overview'} className={'cal14-overview kei-panel-enter' + (detailQuery.isFetching ? ' kei-panel-updating' : '')} aria-busy={detailQuery.isFetching || undefined}>
          <div className="cal14-path" role="group" aria-label={t('校准阶段', 'Calibration stages')}>
            <button
              type="button"
              className="cal14-stage"
              disabled={!activeSummary.can_view_detail}
              onClick={() => activeSummary.can_view_detail && setView('comparison')}
            >
              <Layers aria-hidden="true" />
              <span>
                <b>{t('判定对照', 'Comparison')}</b>
                <small>{t(`${calTotal} 份校准样本`, `${calTotal} calibration samples`)}</small>
              </span>
              <ChevronRight aria-hidden="true" />
            </button>
            <button
              type="button"
              className={'cal14-stage' + (activeSummary.phase === 'calibrating' && calTotal > 0 && calResolved === calTotal ? ' is-current' : '')}
              onClick={() => setModal('evidence')}
            >
              <LockKeyhole aria-hidden="true" />
              <span>
                <b>{t('标准版本', 'Standard')}</b>
                <small>
                  {activeSummary.phase !== 'calibrating' && candidateVersionLabel
                    ? t(`${candidateVersionLabel} 已冻结`, `${candidateVersionLabel} frozen`)
                    : candidateVersionLabel
                      ? t(`${candidateVersionLabel} 预演（待冻结）`, `${candidateVersionLabel} preview (unfrozen)`)
                      : t(`${baselineVersionLabel} 待冻结`, `${baselineVersionLabel} unfrozen`)}
                </small>
              </span>
              <ChevronRight aria-hidden="true" />
            </button>
            <button
              type="button"
              className={'cal14-stage' + (activeDisagreements.length > 0 || (activeSummary.phase === 'calibrating' && calResolved < calTotal) ? ' is-current' : '')}
              onClick={() => {
                if (activeDisagreements.length > 0 && activeSummary.can_manage) {
                  openAdjudicate(activeDisagreements[0])
                } else {
                  setModal('evidence')
                }
              }}
            >
              <Users aria-hidden="true" />
              <span>
                <b>{t('专家盲评', 'Expert review')}</b>
                <small>
                  {activeSummary.phase === 'frozen' && holdTotal !== null && holdResolved !== null
                    ? `${holdResolved} / ${holdTotal}`
                    : `${calResolved} / ${calTotal}`}
                </small>
              </span>
              <ChevronRight aria-hidden="true" />
            </button>
            <button
              type="button"
              className={'cal14-stage' + (activeSummary.phase === 'frozen' ? ' is-current' : '')}
              onClick={() => setModal('evidence')}
            >
              <ShieldCheck aria-hidden="true" />
              <span>
                <b>{t('独立留出验证', 'Independent holdout')}</b>
                <small>
                  {activeSummary.access_role !== 'owner'
                    ? t('留出隔离受限', 'Holdout isolated')
                    : phaseLabel(activeSummary.phase, t)}
                </small>
              </span>
              <ChevronRight aria-hidden="true" />
            </button>
          </div>

          <CalibrationChartCard
            before={chartBefore}
            after={chartAfter}
            baselineLabel={baselineVersionLabel}
            candidateLabel={candidateVersionLabel}
            t={t}
            onOpenComparison={activeSummary.can_view_detail ? () => setView('comparison') : undefined}
          />

          <section className="cal14-card" aria-label={t('独立留出验证', 'Independent holdout validation')}>
            <div className="cal14-row">
              <h2>
                <ShieldCheck aria-hidden="true" />
                {t('独立留出验证', 'Independent holdout')}
              </h2>
              <span className={'cal14-chip ' + (activeSummary.phase === 'validated' ? 'tone-good' : 'tone-warn')}>
                {activeSummary.access_role !== 'owner'
                  ? t('无权查看留出明细', 'Restricted')
                  : phaseLabel(activeSummary.phase, t)}
              </span>
            </div>

            {activeSummary.access_role !== 'owner' ? (
              <>
                <p>
                  {activeSummary.access_role === 'holdout_curator'
                    ? t(
                        `已登记 ${holdTotal ?? 0} 份独立留出样本。留出样本在标准冻结前与维护人隔离，冻结后由维护人汇总核验。`,
                        `${holdTotal ?? 0} independent holdout samples registered. Holdout details remain isolated by role.`,
                      )
                    : t(
                        '留出样本与验证明细仅对本项校准的维护人（冻结后）及独立留出登记人按职责隔离开放，避免非授权角色提前接触留出材料。',
                        'Holdout samples and validation breakdowns are strictly isolated from non-owners to prevent data leakage.',
                      )}
                </p>
                <div className="cal14-line">
                  <span>{t('校准维护人', 'Calibration owner')}</span>
                  <b title={activeSummary.created_by ?? undefined}>{shortSubjectId(activeSummary.created_by)}</b>
                </div>
                <div className="cal14-line">
                  <span>{t('留出登记人', 'Holdout curator')}</span>
                  <b title={activeSummary.holdout_curator ?? undefined}>{shortSubjectId(activeSummary.holdout_curator)}</b>
                </div>
                <div className="cal14-line">
                  <span>{t('盲评专家人数', 'Blind reviewers')}</span>
                  <b>{activeSummary.reviewer_count}</b>
                </div>
              </>
            ) : activeSummary.phase === 'validated' && validationMetrics ? (
              <>
                <div className="cal14-count">
                  <strong>{formatAgreementPercent(validationMetrics.ratePercent, t('无可判样本', 'No data'))}</strong>
                  <b>
                    {t('一致', 'Agree')} {validationMetrics.agreed} / {validationMetrics.compared}
                  </b>
                </div>
                <div className="cal14-rules">
                  <div className={'cal14-rule-row ' + (validationMetrics.compared > 0 ? 'tone-good' : 'tone-warn')}>
                    {validationMetrics.compared > 0 ? <CircleCheck aria-hidden="true" /> : <Clock3 aria-hidden="true" />}
                    <b>{t('可判留出样本', 'Comparable holdout')}</b>
                    <strong>{validationMetrics.compared} / {validationMetrics.total}</strong>
                  </div>
                  <div className={'cal14-rule-row ' + (validationMetrics.missed === 0 && validationMetrics.compared > 0 ? 'tone-good' : 'tone-bad')}>
                    {validationMetrics.missed === 0 && validationMetrics.compared > 0 ? <CircleCheck aria-hidden="true" /> : <CircleX aria-hidden="true" />}
                    <b>{t('漏判 / 误报 / 待判', 'Misses / false alarms / pending')}</b>
                    <strong>{validationMetrics.missed} / {validationMetrics.falsePositive} / {validationMetrics.pending}</strong>
                  </div>
                </div>
                <p>
                  {t(
                    '留出验证结果已按冻结时的留出清单与候选标准重放保存，未发起外部模型调用。',
                    'Holdout validation was replayed deterministically against the frozen holdout roster with zero external calls.',
                  )}
                </p>
              </>
            ) : activeSummary.phase === 'frozen' ? (
              <>
                <div className="cal14-count">
                  <strong>{holdResolved ?? 0}</strong>
                  <span>/ {holdTotal ?? 0}</span>
                  <b>{t('留出样本已形成专家结论', 'holdout samples resolved')}</b>
                </div>
                <div className="cal14-progress" role="progressbar" aria-valuenow={holdTotal ? Math.round(((holdResolved ?? 0) / holdTotal) * 100) : 0} aria-valuemin={0} aria-valuemax={100}>
                  <i style={{ width: `${holdTotal ? Math.min(100, ((holdResolved ?? 0) / holdTotal) * 100) : 0}%` }} />
                </div>
                <div className="cal14-line">
                  <span>{t('待仲裁分歧', 'Pending disagreements')}</span>
                  <b>{activeSummary.holdout_disagreement_count ?? 0}</b>
                </div>
                <p>
                  {holdDisagreements.length > 0
                    ? t('存在专家投票分歧，请先完成仲裁再运行留出验证。', 'Expert votes disagree. Adjudicate conflicts before running holdout validation.')
                    : (holdTotal ?? 0) > 0 && holdResolved === holdTotal
                      ? t('留出样本专家结论已齐备，可按冻结标准运行独立留出验证。', 'All holdout expert labels are resolved and ready for validation.')
                      : t('等待独立盲评专家完成留出样本投票。', 'Waiting for assigned blind reviewers to vote on holdout samples.')}
                </p>
              </>
            ) : (
              <>
                <div className="cal14-count">
                  <strong>{calResolved}</strong>
                  <span>/ {calTotal}</span>
                  <b>{t('校准样本已形成专家结论', 'calibration samples resolved')}</b>
                </div>
                <div className="cal14-progress" role="progressbar" aria-valuenow={calTotal ? Math.round((calResolved / calTotal) * 100) : 0} aria-valuemin={0} aria-valuemax={100}>
                  <i style={{ width: `${calTotal ? Math.min(100, (calResolved / calTotal) * 100) : 0}%` }} />
                </div>
                <div className="cal14-line">
                  <span>{t('待仲裁分歧', 'Pending disagreements')}</span>
                  <b>{activeSummary.calibration_disagreement_count ?? 0}</b>
                </div>
                <p>
                  {t(
                    '标准冻结前，留出材料由独立留出登记人隔离保管，维护人不可提前读取。完成校准样本仲裁并冻结标准后开放留出验证。',
                    'Holdout materials remain sealed by the independent curator until the standard is frozen.',
                  )}
                </p>
              </>
            )}

            <div className="cal14-footer">
              <small>
                {t('盲评由非项目成员的独立评审账号完成', 'Blind voting requires assigned non-member reviewer accounts')}
              </small>
              {activeSummary.can_manage && activeDisagreements.length > 0 && (
                <Button type="button" onClick={() => openAdjudicate(activeDisagreements[0])}>
                  <Scale aria-hidden="true" />
                  {t('处理分歧', 'Adjudicate')}
                </Button>
              )}
              {activeSummary.can_manage && activeSummary.phase === 'calibrating' && calTotal > 0 && calResolved === calTotal && activeDisagreements.length === 0 && (
                <Button type="button" onClick={openFreeze}>
                  <LockKeyhole aria-hidden="true" />
                  {t('冻结校准标准', 'Freeze standard')}
                </Button>
              )}
              {activeSummary.can_manage && activeSummary.phase === 'frozen' && (holdTotal ?? 0) > 0 && holdResolved === holdTotal && holdDisagreements.length === 0 && (
                <Button type="button" disabled={validateMutation.isPending} onClick={() => validateMutation.mutate()}>
                  <ShieldCheck aria-hidden="true" />
                  {validateMutation.isPending ? t('验证中…', 'Validating…') : t('运行留出验证', 'Validate holdout')}
                </Button>
              )}
              {(activeSummary.phase === 'validated' || !activeSummary.can_manage) && (
                <Button type="button" variant="outline" onClick={() => setModal('evidence')}>
                  {t('查看依据', 'Evidence')}
                  <ArrowRight aria-hidden="true" />
                </Button>
              )}
            </div>
          </section>
        </div>
      ) : (
        <section key={activeSummary.id + ':comparison'} className={'cal14-card kei-panel-enter' + (detailQuery.isFetching ? ' kei-panel-updating' : '')} aria-busy={detailQuery.isFetching || undefined} aria-label={t('判定对照列表', 'Comparison cases')}>
          <div className="cal14-row">
            <h2>
              <GitCompareArrows aria-hidden="true" />
              {t('同一批回答，核对两版判定', 'Same answers, two standards')}
            </h2>
            <small>
              {baselineVersionLabel} {candidateVersionLabel ? `→ ${candidateVersionLabel}` : ''}
            </small>
          </div>

          {activeComparison ? (
            <>
              <div className="cal14-kpis">
                {(() => {
                  const b = calibrationAgreementMetrics(activeComparison.before)
                  const a = calibrationAgreementMetrics(activeComparison.after)
                  return [
                    [t('与专家一致', 'Agreement'), formatAgreementPercent(b.ratePercent, '—'), formatAgreementPercent(a.ratePercent, '—')],
                    [t('误报', 'False alarms'), String(b.falsePositive), String(a.falsePositive)],
                    [t('漏判', 'Misses'), String(b.missed), String(a.missed)],
                    [t('待判', 'Pending'), String(b.pending), String(a.pending)],
                  ].map(([label, left, right]) => (
                    <div key={label}>
                      <small>{label}</small>
                      <b>
                        {left}
                        <ArrowRight aria-hidden="true" />
                        {right}
                      </b>
                    </div>
                  ))
                })()}
              </div>
              <div className="cal14-table-head">
                <span>{t('校准样本', 'Sample')}</span>
                <span>{t('原标准', 'Base')} {baselineVersionLabel}</span>
                <span>{t('候选', 'Candidate')} {candidateVersionLabel}</span>
                <span>{t('专家结论', 'Expert')}</span>
                <span>{t('变化', 'Outcome')}</span>
              </div>
              {activeComparison.cases.map(item => {
                const review = detail?.samples.find(entry => entry.sample.id === item.sample_id)
                const improved = (item.after_agreement === 'detected' || item.after_agreement === 'correct_pass') &&
                  !(item.before_agreement === 'detected' || item.before_agreement === 'correct_pass')
                const agreed = item.after_agreement === 'detected' || item.after_agreement === 'correct_pass'
                return (
                  <button
                    key={item.sample_id}
                    type="button"
                    className="cal14-table-row"
                    onClick={() => { setSelectedSampleId(item.sample_id); setModal('sample') }}
                  >
                    <b>
                      <small>{item.source.item}</small>
                      {review?.question ?? item.run_id}
                    </b>
                    <span className={'cal14-badge verdict-' + item.before.verdict}>{verdictLabel(item.before.verdict, t)}</span>
                    <span className={'cal14-badge verdict-' + item.after.verdict}>{verdictLabel(item.after.verdict, t)}</span>
                    <span className={'cal14-badge verdict-' + (item.reference?.verdict ?? 'pending')}>
                      {verdictLabel(item.reference?.verdict, t)}
                    </span>
                    <span style={{ color: agreed ? 'var(--cal-green)' : 'var(--cal-red)', fontWeight: 600 }}>
                      {improved ? t('已纠正', 'Corrected') : agreed ? t('一致', 'Agreed') : t('待改进', 'Mismatch')}
                    </span>
                    <ChevronRight aria-hidden="true" />
                  </button>
                )
              })}
            </>
          ) : (
            <>
              <p className="cal14-notice" role="status">
                <Info aria-hidden="true" />
                <span>
                  {t(
                    '尚未冻结候选版本。可在右上角选择候选标准版本进行预演对照，或点击下方样本查看投票与仲裁状态。',
                    'No frozen candidate yet. Select a candidate version above to preview comparisons, or inspect individual calibration samples below.',
                  )}
                </span>
              </p>
              {calSamples.map(item => (
                <button
                  key={item.sample.id}
                  type="button"
                  className="cal14-table-row"
                  onClick={() => { setSelectedSampleId(item.sample.id); setModal('sample') }}
                >
                  <b>
                    <small>{item.sample.registration.source.item}</small>
                    {item.question}
                  </b>
                  <span className={'cal14-badge verdict-' + item.sample.before.verdict}>
                    {verdictLabel(item.sample.before.verdict, t)}
                  </span>
                  <span className="cal14-badge">{t('未选候选', 'No candidate')}</span>
                  <span className={'cal14-badge verdict-' + (item.resolution?.verdict ?? 'pending')}>
                    {item.resolution ? verdictLabel(item.resolution.verdict, t) : t(`已投 ${item.votes.length}/${reviewerCount}`, `Votes ${item.votes.length}/${reviewerCount}`)}
                  </span>
                  <span>{item.adjudication ? t('已仲裁', 'Adjudicated') : item.resolution ? t('一致', 'Unanimous') : t('待完成', 'Pending')}</span>
                  <ChevronRight aria-hidden="true" />
                </button>
              ))}
            </>
          )}

          <div className="cal14-footer">
            <small>
              {t(
                `校准集共 ${calTotal} 份样本 · 已形成专家结论 ${calResolved} 份`,
                `${calTotal} calibration samples · ${calResolved} resolved`,
              )}
            </small>
            <Button type="button" variant="outline" onClick={() => setView('overview')}>
              <ArrowLeft aria-hidden="true" />
              {t('返回概览', 'Back to overview')}
            </Button>
          </div>
        </section>
      )}

      <CalibrationPopup title={t('验证依据与回溯信息', 'Validation evidence')} open={modal === 'evidence'} onClose={() => setModal('')} t={t}>
        <div className="cal14-line"><span>{t('校准编号', 'Calibration ID')}</span><code>{activeSummary.id}</code></div>
        <div className="cal14-line"><span>{t('当前阶段', 'Phase')}</span><b>{phaseLabel(activeSummary.phase, t)}</b></div>
        {activeSummary.baseline && (
          <>
            <div className="cal14-line"><span>{t('基准场景与题本', 'Baseline suite')}</span><b>{activeSummary.baseline.suite_id} / {activeSummary.baseline.suite_version_id} (v{activeSummary.baseline.version})</b></div>
            <div className="cal14-line"><span>{t('基准规则摘要', 'Baseline SHA-256')}</span><code>{activeSummary.baseline.sha256}</code></div>
          </>
        )}
        {detail?.frozen && (
          <>
            <div className="cal14-line"><span>{t('冻结候选版本', 'Frozen candidate')}</span><b>v{detail.frozen.comparison.candidate.version} · {detail.frozen.comparison.candidate.rule_version_id}</b></div>
            <div className="cal14-line"><span>{t('冻结依据', 'Freeze basis')}</span><b>{detail.frozen.request.basis}</b></div>
            <div className="cal14-line"><span>{t('留出名单摘要', 'Holdout roster SHA-256')}</span><code>{detail.frozen.holdout_sha256}</code></div>
          </>
        )}
        {detail?.validation && (
          <div className="cal14-line"><span>{t('留出验证时间', 'Validated at')}</span><b>{detail.validation.validated_at}</b></div>
        )}
        <p>{t('所有样本计数与分母均来自已持久化的校准快照，重放过程不产生外部模型调用。', 'All counts and denominators come directly from persisted calibration snapshots with zero external model calls.')}</p>
      </CalibrationPopup>

      <CalibrationPopup title={t('样本判定依据', 'Sample evidence')} open={modal === 'sample' && Boolean(selectedSample)} onClose={() => setModal('')} t={t}>
        {selectedSample && (
          <>
            <h3>{selectedSample.sample.registration.source.item} · {selectedSample.question}</h3>
            {selectedSample.actual_answer?.text && (
              <div className="cal14-answer">
                <small>{t('助手回答', 'Answer')}</small>
                <p>{selectedSample.actual_answer.text}</p>
              </div>
            )}
            <div className="cal14-line"><span>{t('运行编号', 'Run ID')}</span><code>{selectedSample.sample.run_id}</code></div>
            <div className="cal14-line"><span>{t('运行摘要', 'Run SHA-256')}</span><code>{selectedSample.sample.run_sha256}</code></div>
            <div className="cal14-line"><span>{t('原标准判定', 'Baseline verdict')}</span><b>{verdictLabel(selectedSample.sample.before.verdict, t)} · {selectedSample.sample.before.reason}</b></div>
            {selectedComparisonCase && (
              <div className="cal14-line"><span>{t('候选标准判定', 'Candidate verdict')}</span><b>{verdictLabel(selectedComparisonCase.after.verdict, t)} · {selectedComparisonCase.after.reason}</b></div>
            )}
            <div className="cal14-line"><span>{t('专家投票', 'Expert votes')}</span><b>{selectedSample.votes.length} / {reviewerCount}</b></div>
            {selectedSample.votes.map(vote => (
              <div className="cal14-line" key={vote.subject}>
                <span title={vote.subject}>{shortSubjectId(vote.subject)}</span>
                <b>{verdictLabel(vote.ballot.verdict, t)} · {vote.ballot.basis}</b>
              </div>
            ))}
            {selectedSample.adjudication && (
              <div className="cal14-line">
                <span title={selectedSample.adjudication.subject}>
                  {t('仲裁结论', 'Adjudication')} ({shortSubjectId(selectedSample.adjudication.subject)})
                </span>
                <b>{verdictLabel(selectedSample.adjudication.decision.verdict, t)} · {selectedSample.adjudication.decision.basis}</b>
              </div>
            )}
            {activeSummary.can_manage && pendingDisagreements([selectedSample], reviewerCount).length > 0 && (
              <Button type="button" onClick={() => openAdjudicate(selectedSample)}>
                <Scale aria-hidden="true" />
                {t('进入仲裁', 'Adjudicate this sample')}
              </Button>
            )}
          </>
        )}
      </CalibrationPopup>

      <CalibrationPopup title={t('专家分歧仲裁', 'Expert adjudication')} open={modal === 'adjudicate' && Boolean(selectedSample)} onClose={() => setModal('')} t={t}>
        {selectedSample && (
          <>
            <h3>{selectedSample.sample.registration.source.item} · {selectedSample.question}</h3>
            {selectedSample.actual_answer?.text && (
              <div className="cal14-answer">
                <small>{t('助手回答', 'Answer')}</small>
                <p>{selectedSample.actual_answer.text}</p>
              </div>
            )}
            {selectedSample.votes.map(vote => (
              <div className="cal14-line" key={vote.subject}>
                <span>{t('专家', 'Expert')} {vote.subject}</span>
                <b>{verdictLabel(vote.ballot.verdict, t)} · {vote.ballot.basis}</b>
              </div>
            ))}
            <div className="cal14-ballot">
              <div className="cal14-vote-group" role="group" aria-label={t('仲裁结论', 'Adjudication verdict')}>
                {(
                  [
                    ['passed', t('通过', 'Pass')],
                    ['failed', t('未通过', 'Fail')],
                    ['pending', t('待判', 'Pending')],
                  ] as const
                ).map(([code, label]) => (
                  <button
                    key={code}
                    type="button"
                    data-verdict={code}
                    aria-pressed={adjudicateVerdict === code}
                    onClick={() => setAdjudicateVerdict(code)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label>
                {t('仲裁依据', 'Adjudication basis')}
                <textarea
                  rows={3}
                  value={adjudicateBasis}
                  onChange={e => setAdjudicateBasis(e.target.value)}
                  placeholder={t('说明裁定理由并引用原文或轨迹依据…', 'Explain your ruling with evidence…')}
                />
              </label>
              {actionError && <p className="cal14-notice is-error" role="alert">{actionError}</p>}
              <Button
                type="button"
                disabled={adjudicateMutation.isPending}
                onClick={() => {
                  if (!adjudicateVerdict || !adjudicateBasis.trim()) {
                    setActionError(t('请选择仲裁结论并填写依据。', 'Select a verdict and enter a reason.'))
                    return
                  }
                  adjudicateMutation.mutate({
                    sampleId: selectedSample.sample.id,
                    verdict: adjudicateVerdict,
                    basis: adjudicateBasis.trim(),
                  })
                }}
              >
                <ClipboardCheck aria-hidden="true" />
                {adjudicateMutation.isPending ? t('保存中…', 'Saving…') : t('记录仲裁', 'Save ruling')}
              </Button>
            </div>
          </>
        )}
      </CalibrationPopup>

      <CalibrationPopup title={t('冻结校准标准', 'Freeze calibration standard')} open={modal === 'freeze'} onClose={() => setModal('')} t={t}>
        <div className="cal14-ballot">
          <label>
            {t('选择候选场景发布版本', 'Candidate published scenario version')}
            <select
              className="cal14-select"
              value={freezeCandidate}
              onChange={e => setFreezeCandidate(e.target.value ? Number(e.target.value) : '')}
            >
              <option value="">{t('请选择候选版本', 'Select candidate version')}</option>
              {candidateOptions.map(ver => (
                <option key={ver.version} value={ver.version}>
                  v{ver.version} · {ver.snapshot_sha256.slice(0, 12)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('冻结说明', 'Freeze basis')}
            <textarea
              rows={3}
              value={freezeBasis}
              onChange={e => setFreezeBasis(e.target.value)}
              placeholder={t('记录标准修订要点与冻结原因…', 'Summarize the standard revision and freeze basis…')}
            />
          </label>
          {actionError && <p className="cal14-notice is-error" role="alert">{actionError}</p>}
          <Button
            type="button"
            disabled={freezeMutation.isPending}
            onClick={() => {
              if (!freezeCandidate || !freezeBasis.trim()) {
                setActionError(t('请选择候选版本并填写冻结说明。', 'Choose a candidate version and enter a freeze basis.'))
                return
              }
              freezeMutation.mutate({ candidateVersion: Number(freezeCandidate), basis: freezeBasis.trim() })
            }}
          >
            <LockKeyhole aria-hidden="true" />
            {freezeMutation.isPending ? t('冻结中…', 'Freezing…') : t('确认冻结标准', 'Confirm freeze')}
          </Button>
        </div>
      </CalibrationPopup>
    </section>
  )
}
