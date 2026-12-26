import { lazy, Suspense, type ComponentProps } from 'react'
import { ChevronRight, FileText, GitCompareArrows } from 'lucide-react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { listAnalysisComparisons, listAnalysisExperiments, listAnalysisReports, type AnalysisCursor } from '@/api/client'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { AnalysisComparisonPage } from './AnalysisComparison'
import { AnalysisDiagnosisPage } from './AnalysisDiagnosis'
import { AnalysisReportPage, reportKindText } from './AnalysisReports'
import type { ReviewMemory } from './HumanReviewWorkspace'
import { AnalysisAccess, AnalysisBack, AnalysisLink, AnalysisPager, AnalysisResult, AnalysisSearch,
  useAnalysis, useAnalysisRead, type AnalysisReading } from './AnalysisUI'
import { analysisComparisonHref, analysisReportHref, comparisonsHref, reportsHref, type AnalysisRoute } from './analysisRoutes'
import { experimentHref } from './shared'
import { RunSegments } from './ProjectRunBoard'
import { workspaceHref, type WorkspaceLanguage } from './workspaceNavigation'
import {
  getLoadedHumanReviewWorkspace, getLoadedRetestWorkspace, loadHumanReviewWorkspace, loadRetestWorkspace,
} from './workspacePrefetch'
import type { WorkspaceProjects } from './workspaceProjects'
import './project-runs.css'
import './analysis-workspace.css'
import './quality-workspace.css'

const PAGE_SIZE = 8
const LazyHumanReviewWorkspace = lazy(async () => ({ default: (await loadHumanReviewWorkspace()).HumanReviewWorkspace }))
const LazyRetestWorkspace = lazy(async () => ({ default: (await loadRetestWorkspace()).RetestWorkspace }))

function HumanReviewRoute(props: ComponentProps<typeof LazyHumanReviewWorkspace> & { language: WorkspaceLanguage }) {
  const { language, ...rest } = props
  const Loaded = getLoadedHumanReviewWorkspace()
  if (Loaded) return <Loaded {...rest} />
  return <Suspense fallback={<p role="status" className="analysis-notice kei-delayed-status">
    {language === 'en' ? 'Reading the workspace…' : '正在读取工作区…'}</p>}>
    <LazyHumanReviewWorkspace {...rest} />
  </Suspense>
}

function RetestRoute(props: ComponentProps<typeof LazyRetestWorkspace> & { language: WorkspaceLanguage }) {
  const { language, ...rest } = props
  const Loaded = getLoadedRetestWorkspace()
  if (Loaded) return <Loaded {...rest} />
  return <Suspense fallback={<p role="status" className="analysis-notice kei-delayed-status">
    {language === 'en' ? 'Reading the workspace…' : '正在读取工作区…'}</p>}>
    <LazyRetestWorkspace {...rest} />
  </Suspense>
}

function useDirectoryPage() {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const search = params.get('q') ?? ''
  const [time, identifier, extra] = (params.getAll('cursor').at(-1) ?? '').split('|')
  const after = time && identifier && !extra && Number.isFinite(Date.parse(time)) && /^[\da-f-]{36}$/i.test(identifier)
    ? { recorded_at: time, id: identifier } : undefined
  const before = Boolean(after && params.get('before') === 'true')
  function setSource(value: string) {
    const next = new URLSearchParams(params)
    next.set('source', value)
    next.delete('cursor'); next.delete('before'); next.delete('offset'); next.delete('q')
    setParams(next, { state })
  }
  function submit(query: string) {
    const next = new URLSearchParams(params)
    if (query) next.set('q', query)
    else next.delete('q')
    next.delete('cursor'); next.delete('before'); next.delete('offset')
    setParams(next, { state })
  }
  function page(cursor: AnalysisCursor, previous = false) {
    const next = new URLSearchParams(params)
    next.set('cursor', `${cursor.recorded_at}|${cursor.id}`)
    if (previous) next.set('before', 'true')
    else next.delete('before')
    setParams(next, { state })
  }
  return { search, after, before, page, submit, params, setParams, setSource }
}

function ReportDirectory() {
  const { project, t } = useAnalysis()
  const { search, after, before, page, submit, params } = useDirectoryPage()
  const run = params.get('run') ?? undefined
  const result = useAnalysisRead(['reports', search, after, before, run], signal =>
    listAnalysisReports(project, { search, after, before, run }, signal))
  return <>
    {run && <AnalysisBack fallback={reportsHref(project)} label={t('返回来源', 'Back to source')} />}
    <header className="analysis-title"><h1>{t('评测报告', 'Evaluation reports')}</h1></header>
    <section className="analysis-card">
      <header><h2><FileText aria-hidden="true" />{t('已存报告版本', 'Saved report versions')}</h2></header>
      <div className="analysis-filters"><AnalysisSearch key={search} search={search} submit={submit}
        label={t('搜索报告、运行或题号', 'Search report, run, or question IDs')} />
        {run && <span>{t('运行范围', 'Run scope')} · {run}</span>}
      </div>
      <AnalysisResult result={result}>{data => <>
        {data.items.length ? <div className="analysis-directory analysis-table-card">
          <Table className="analysis-data-table" aria-label={t('已存报告版本', 'Saved report versions')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('题目与版本', 'Question & version')}</TableHead>
                <TableHead>{t('运行与场景发布', 'Run & scenario release')}</TableHead>
                <TableHead>{t('报告类型', 'Report type')}</TableHead>
                <TableHead>{t('报告编号', 'Report ID')}</TableHead>
                <TableHead className="analysis-col-action">{t('详情', 'Details')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map(item => <TableRow key={item.id}>
                <TableCell data-label={t('题目与版本', 'Question & version')}>
                  <strong className="analysis-cell-primary">{item.case_id} · {item.version}</strong>
                </TableCell>
                <TableCell data-label={t('运行与场景发布', 'Run & scenario release')}>
                  <span className="analysis-cell-sub">{item.run_id} · {t('场景发布', 'Scenario release')} v{item.scenario_version}</span>
                </TableCell>
                <TableCell data-label={t('报告类型', 'Report type')}>
                  <span className="analysis-table-pill" data-kind={item.kind}>{reportKindText(item.kind, t)}</span>
                </TableCell>
                <TableCell data-label={t('报告编号', 'Report ID')}>
                  <code className="analysis-short-id" title={item.id}>{item.id.slice(0, 8)}</code>
                </TableCell>
                <TableCell className="analysis-col-action" data-label={t('详情', 'Details')}>
                  <AnalysisLink href={analysisReportHref(project, { kind: item.kind, id: item.id, digest: item.sha256 })}
                    anchor={'report-entry-' + item.id}
                    className="analysis-table-action">
                    {t('查看报告', 'View report')} <ChevronRight aria-hidden="true" />
                  </AnalysisLink>
                </TableCell>
              </TableRow>)}
            </TableBody>
          </Table>
        </div> : <p role="status">{t('当前范围没有已存报告。读时核对可从运行记录打开。',
          'There are no saved reports in this scope. Open a run to check its rules on read.')}</p>}
        <AnalysisPager total={data.total} start={data.start} end={data.start ? data.start + data.items.length - 1 : 0}
          previous={data.previous ? () => page(data.previous!, true) : undefined} next={data.next ? () => page(data.next!) : undefined} />
      </>}</AnalysisResult>
    </section>
  </>
}

function FrozenDirectory({ directory }: { directory: ReturnType<typeof useDirectoryPage> }) {
  const { project, t, language } = useAnalysis()
  const { search, after, before, page, submit, params } = directory
  const report = params.get('report') ?? undefined
  const run = params.get('run') ?? undefined
  const sourceDigest = params.get('source_digest') ?? undefined
  const source = { report, run, sourceDigest }
  const result = useAnalysisRead(['comparisons', search, after, before, source], signal =>
    listAnalysisComparisons(project, { search, after, before, ...source }, signal))
  return <>
    <div className="analysis-filters"><AnalysisSearch key={search} search={search} submit={submit}
      label={t('搜索比较或版本标识', 'Search comparison or version IDs')} />
      {(report || run) && <Link className="analysis-link" to={workspaceHref(comparisonsHref(project), language)}>
        {t('清除来源筛选', 'Clear source filter')}</Link>}</div>
    <AnalysisResult result={result}>{data => <>
      {data.items.length ? <div className="analysis-directory analysis-table-card">
        <Table className="analysis-data-table" aria-label={t('冻结比较目录', 'Frozen comparisons')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('基线版本', 'Baseline version')}</TableHead>
              <TableHead>{t('比较编号', 'Comparison ID')}</TableHead>
              <TableHead className="analysis-col-action">{t('候选对照', 'Candidate comparisons')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map(item => <TableRow key={item.id}>
              <TableCell data-label={t('基线版本', 'Baseline version')}>
                <strong className="analysis-cell-primary">{t('基线', 'Baseline')} · {item.baseline}</strong>
              </TableCell>
              <TableCell data-label={t('比较编号', 'Comparison ID')}>
                <code className="analysis-short-id" title={item.id}>{item.id.slice(0, 8)}</code>
              </TableCell>
              <TableCell className="analysis-col-action" data-label={t('候选对照', 'Candidate comparisons')}>
                <div className="analysis-table-pills">{item.candidates.map(candidate => <AnalysisLink key={candidate}
                  anchor={`comparison-entry-${item.id}-${candidate}`}
                  href={analysisComparisonHref(project, item.id, candidate, item.sha256, source)}
                  className="analysis-candidate-pill">
                  {t('对照', 'Compare with')} {candidate} <ChevronRight aria-hidden="true" />
                </AnalysisLink>)}</div>
              </TableCell>
            </TableRow>)}
          </TableBody>
        </Table>
      </div> : <p role="status">{report || run ? t('当前来源没有已存比较。', 'No saved comparison is linked to this source.')
        : t('当前范围没有已存比较。', 'There are no saved comparisons in this scope.')}</p>}
      <AnalysisPager total={data.total} start={data.start} end={data.start ? data.start + data.items.length - 1 : 0}
        previous={data.previous ? () => page(data.previous!, true) : undefined} next={data.next ? () => page(data.next!) : undefined} />
    </>}</AnalysisResult>
  </>
}

function LegacyDirectory({ directory }: { directory: ReturnType<typeof useDirectoryPage> }) {
  const { project, language, t } = useAnalysis()
  const { params, setParams } = directory
  const offset = Math.max(0, Number.parseInt(params.get('offset') ?? '0', 10) || 0)
  const result = useAnalysisRead(['legacy-experiments', offset], signal => listAnalysisExperiments(project, offset, signal))
  function page(next: number) {
    setParams(new URLSearchParams({ source: 'legacy', offset: String(next), lang: language }))
  }
  return <>
    <p className="analysis-dir-note">{t('历史实验按现有实验记录实时读取。', 'Legacy experiments are read from the current experiment records.')}</p>
    <AnalysisResult result={result}>{data => <>
      {data.items.length ? <div className="analysis-directory analysis-table-card">
        <Table className="analysis-data-table" aria-label={t('历史实验目录', 'Legacy experiments')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('实验标题', 'Experiment title')}</TableHead>
              <TableHead>{t('实验编号', 'Experiment ID')}</TableHead>
              <TableHead className="analysis-col-action">{t('操作', 'Action')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map(item => <TableRow key={item.id}>
              <TableCell data-label={t('实验标题', 'Experiment title')}>
                <strong className="analysis-cell-primary">{item.title}</strong>
              </TableCell>
              <TableCell data-label={t('实验编号', 'Experiment ID')}>
                <code className="analysis-short-id" title={item.id}>{item.id.slice(0, 8)}</code>
              </TableCell>
              <TableCell className="analysis-col-action" data-label={t('操作', 'Action')}>
                <Link className="analysis-table-action" to={workspaceHref(experimentHref(project, item.id), language)}>
                  {t('查看实验', 'View experiment')} <ChevronRight aria-hidden="true" />
                </Link>
              </TableCell>
            </TableRow>)}
          </TableBody>
        </Table>
      </div> : <p role="status">{t('暂无历史实验。', 'No legacy experiments are available.')}</p>}
      <AnalysisPager total={data.total} start={offset + 1} end={offset + data.items.length}
        previous={offset ? () => page(Math.max(0, offset - PAGE_SIZE)) : undefined}
        next={offset + data.items.length < data.total && data.items.length > 0 ? () => page(offset + PAGE_SIZE) : undefined} />
    </>}</AnalysisResult>
  </>
}

function ComparisonDirectory() {
  const { project, t } = useAnalysis()
  const directory = useDirectoryPage()
  const related = directory.params.has('run') || directory.params.has('report')
  const source = !related && directory.params.get('source') === 'legacy' ? 'legacy' : 'frozen'
  return <>
    {related && <AnalysisBack fallback={reportsHref(project)} label={t('返回报告', 'Back to report')} />}
    <header className="analysis-title"><h1>{t('版本比较', 'Compare versions')}</h1></header>
    <section className="analysis-card">
      <header><h2><GitCompareArrows aria-hidden="true" />{source === 'frozen' ? t('冻结比较', 'Frozen comparisons') : t('历史实验', 'Legacy experiments')}</h2>
        {!related && <RunSegments items={[["frozen", t('冻结比较', 'Frozen')], ["legacy", t('历史实验', 'Legacy')]]}
          selected={source} onChange={directory.setSource} label={t('比较来源', 'Comparison source')} />}</header>
      <div key={source} className="kei-panel-enter">
        {source === 'frozen' ? <FrozenDirectory directory={directory} /> : <LegacyDirectory directory={directory} />}
      </div>
    </section>
  </>
}

export function AnalysisWorkspace({ route, language, access, reading, reviewMemory }: {
  route: AnalysisRoute; language: WorkspaceLanguage; access: WorkspaceProjects; reading: AnalysisReading; reviewMemory: ReviewMemory
}) {
  return <AnalysisAccess.Provider value={{ project: route.project, language, access, reading }}>
    <section className="analysis-workspace" lang={language === 'en' ? 'en' : 'zh-CN'}>
      {route.kind === 'review' ? <HumanReviewRoute memory={reviewMemory} language={language} />
        : route.kind === 'retest' ? <RetestRoute memory={reviewMemory.retests} language={language} />
        : route.kind === 'reports' ? <ReportDirectory /> : route.kind === 'comparisons' ? <ComparisonDirectory />
        : route.kind === 'comparison' ? <AnalysisComparisonPage id={route.id} candidate={route.candidate} digest={route.digest} />
          : route.kind === 'diagnosis' ? <AnalysisDiagnosisPage run={route.run} digest={route.digest} />
            : route.kind === 'report' ? <AnalysisReportPage
                key={`report:${route.reference.kind}:${route.reference.id}:${route.reference.digest}`} route={route} />
              : route.kind === 'run-report' ? <AnalysisReportPage
                key={`run-report:${route.run}:${route.digest}`} route={{ ...route, kind: 'run-report' }} /> : null}
    </section>
  </AnalysisAccess.Provider>
}
