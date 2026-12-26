import { useLayoutEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, BookOpen, Braces, CircleDot, FileText, Layers3, Network, Sheet, SquareCheck } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { listExperiments, readComparison, workspaceCacheTimes, type CaseJudgment, type ExperimentComparison, type FrozenSource } from '@/api/client'
import { CopyValue } from '@/components/CopyButton'
import { LineageGraph, SampleFields, type LineageNode, type LineageNodeId } from './AssetViews'
import { AttemptEvidence } from './AttemptEvidence'
import { RegistryFailure } from './ProjectRegistry'
import { answerText, JudgedOutput, QualityTable } from './Quality'
import { CaseWorkflow, CaseWorkflowLink } from './CaseWorkflow'
import { dateLabel, distinctRecordLabels, findSource, sourceLabel, versionName } from './recordLabels'
import { catalogLink, experimentHref, Modal, Status, views, type ExperimentRoute } from './shared'

const tabs = [['quality', SquareCheck], ['schema', Sheet], ['lineage', Network]] as const
const methods = { amount: '换算金额', citation_page: '核对原文页码', refusal: '核对是否说明资料不足' } as const
const changes = { regressed: '由对变错', fixed: '已修复', unjudged: '未判定' } as const
export const comparisonPageTitle = '改动对比 | KEI Fabric'

const pageLabel = (page: number) => `第 ${page} 页`

function answerPass(result: CaseJudgment) {
  return result.status === 'unjudged' ? null : result.status === 'passed'
}

function ExperimentDirectory({ project }: { project: string }) {
  const catalog = useQuery({
    queryKey: ['project-experiments', project],
    queryFn: ({ signal }) => listExperiments(project, signal),
    ...workspaceCacheTimes,
  })
  useLayoutEffect(() => { document.title = comparisonPageTitle }, [])
  const names = distinctRecordLabels(catalog.data?.map(experiment => experiment.title) ?? [])
  return <section className="standalone motion-page experiment-directory">
    <header>
      <h1>改动对比</h1>
      <Link className="text-link" to={catalogLink(project)}>返回项目目录</Link>
    </header>
    {catalog.isPending && <p role="status">正在读取对比记录…</p>}
    {catalog.isError && <RegistryFailure error={catalog.error} retry={() => void catalog.refetch()}
      unavailable="暂时无法读取对比记录。" />}
    {catalog.isSuccess && catalog.data.length === 0 && <p role="status">这个项目还没有对比记录。</p>}
    {catalog.isSuccess && catalog.data.map((experiment, index) => (
      <Link className="asset-result" key={experiment.id} to={experimentHref(project, experiment.id)}>
        <span className="asset-glyph"><Layers3 size={21} /></span>
        <span><b>{names[index]}</b><small>评测截至 <time dateTime={experiment.as_of}>{dateLabel(experiment.as_of)}</time></small></span>
        <ArrowUpRight size={16} />
      </Link>
    ))}
  </section>
}

function ReadComparison({ route, visible }: { route: ExperimentRoute; visible: boolean }) {
  const { project, id } = route
  const comparison = useQuery({
    queryKey: ['experiment-comparison', project, id],
    queryFn: ({ signal }) => readComparison(project, id, signal),
    ...workspaceCacheTimes,
  })
  const title = visible && comparison.isSuccess ? comparison.data.manifest.suite.title : undefined
  useLayoutEffect(() => {
    document.title = title ? title + ' · ' + comparisonPageTitle : comparisonPageTitle
    return () => { document.title = comparisonPageTitle }
  }, [title])
  const directory = <Link className="text-link" to={experimentHref(project)}>返回改动对比</Link>
  if (!comparison.isSuccess) {
    return <section className="standalone motion-page">
      <header><h1>改动对比</h1>{directory}</header>
      {comparison.isFetching && <p role="status">正在读取这次对比…</p>}
      {comparison.isError && <RegistryFailure error={comparison.error} retry={() => void comparison.refetch()}
        unavailable="暂时无法读取这次对比。" notFound="这条对比记录不存在或你没有访问权限。" />}
    </section>
  }
  return <Comparison route={route} data={comparison.data} directory={directory}
    refreshing={comparison.isFetching} refresh={() => void comparison.refetch()} />
}

function Comparison({ route, data, directory, refreshing, refresh }: {
  route: ExperimentRoute; data: ExperimentComparison; directory: ReactNode; refreshing: boolean; refresh: () => void
}) {
  const { project, id, view, detail } = route
  const [params] = useSearchParams()
  const { manifest, manifest_sha256: digest } = data
  const { suite, baseline, candidate } = manifest
  const [source, setSource] = useState<FrozenSource | null>(null)
  const criteria = new Map(suite.rule.criteria.map(criterion => [criterion.id, criterion]))
  const sample = suite.cases.map(item => {
    const excerpt = findSource(suite.sources, item.source)
    return {
      id: item.id, input: item.input_text, expected: item.expected, critical: item.critical,
      criterion: criteria.get(item.criterion_id), excerpt, page: excerpt && pageLabel(excerpt.page),
    }
  })
  const cases = new Map(sample.map(item => [item.id, item]))
  const rows = data.cases.map(pair => {
    const item = cases.get(pair.case_id)!
    return {
      ...item, title: item.input, pair,
      base: answerText(pair.baseline), candidate: answerText(pair.candidate),
      basePass: answerPass(pair.baseline), candidatePass: answerPass(pair.candidate),
      status: pair.change === 'unchanged'
        ? pair.baseline.status === 'passed' ? '仍然通过' : '仍未通过'
        : changes[pair.change],
    }
  })
  const selected = view === 'quality' && params.get('repair') === '1'
    ? rows.find(row => row.id === detail) : undefined
  if (selected) return <CaseWorkflow key={selected.id} project={project} comparison={data}
    pair={selected.pair} refreshComparison={refresh} />
  const first = sample[0]
  const fields = [
    ['id', '题目编号', 'string', first.id],
    ['input_text', '任务输入', 'string', first.input],
    ['expected', '预期回答', 'string', first.expected],
    ['source', '原文位置', 'reference', first.excerpt ? sourceLabel(first.excerpt) : '无来源'],
    ['criterion_id', '评分条件编号', 'string', first.criterion?.id ?? ''],
    ['critical', '关键题', 'boolean', String(first.critical)],
  ]
  const lineage: Record<LineageNodeId, LineageNode> = {
    source: { title: '评测用的原文', type: '资料', id: `${suite.sources.length} 段摘录`, Icon: FileText },
    rule: { title: '如何给题目评分', type: '评分规则', id: `${suite.rule.criteria.length} 条规则`, Icon: Braces },
    suite: { title: suite.title, type: '评测集', id: `${suite.cases.length} 道题`, Icon: Layers3 },
    base: { title: versionName(baseline, '改动前使用的版本'), type: '改动前', id: '', Icon: CircleDot },
    candidate: { title: versionName(candidate, '改动后使用的版本'), type: '改动后', id: '', Icon: CircleDot },
  }
  const sourceNames = distinctRecordLabels(suite.sources.map(sourceLabel))

  function describeNode(node: LineageNodeId) {
    if (node === 'source') return suite.sources.length ? <ul className="frozen-sources">
      {suite.sources.map((excerpt, index) => <li key={`${excerpt.source_id}/${excerpt.version_id}/${excerpt.page}`}>
        <button type="button" className="text-link" onClick={() => setSource(excerpt)}>
          {sourceNames[index]}<ArrowUpRight size={14} />
        </button>
      </li>)}
    </ul> : <p>这套题没有附原文。</p>
    if (node === 'rule') return <ul className="frozen-sources">
      {suite.rule.criteria.map(criterion => <li key={criterion.id}>
        <code>{criterion.id}</code> · {criterion.method ? methods[criterion.method] : '没有可用的评分规则'}
        <p>{criterion.condition}</p>
      </li>)}
    </ul>
    if (node === 'suite') return <>
      <p>这次对比使用了 {suite.cases.length} 道题。</p>
      <Link className="text-link" to={experimentHref(project, id, 'schema')}>查看题目与字段<ArrowUpRight size={14} /></Link>
    </>
    const version = node === 'base' ? baseline : candidate
    return <details className="record-details">
      <summary>技术记录</summary>
      <dl className="registry-version">
        <div><dt>登记编号</dt><dd><code>{version.id}</code></dd></div>
        <div><dt>代码提交</dt><dd><CopyValue value={version.source_commit} label="代码提交" /></dd></div>
        <div><dt>构建校验值</dt><dd><CopyValue value={version.build_sha256} label="构建校验值" /></dd></div>
        <div><dt>资料引用</dt><dd><code>{version.source_ref}</code></dd></div>
      </dl>
    </details>
  }

  return <>
    <header className="asset-head comparison-head">
      <div className="identity">
        {directory}
        <h1>{suite.title}</h1>
        <p>评测截至 <time dateTime={manifest.as_of} title={manifest.as_of}>{dateLabel(manifest.as_of)}</time></p>
      </div>
      <button type="button" className="btn" onClick={refresh} disabled={refreshing}>{refreshing ? '正在刷新…' : '刷新比较'}</button>
    </header>
    <details className="record-details comparison-record">
      <summary>技术记录</summary>
      <dl className="registry-version">
        <div><dt>对比记录编号</dt><dd><code>{id}</code></dd></div>
        <div><dt>评测集记录</dt><dd><code>{suite.suite_id} / {suite.version_id}</code></dd></div>
        <div><dt>评分规则记录</dt><dd><code>{suite.rule.id} / {suite.rule.version_id}</code></dd></div>
        <div><dt>清单校验值</dt><dd><CopyValue value={digest} label="清单校验值" /></dd></div>
      </dl>
    </details>
    <div className="tabbar">
      <nav aria-label="对比记录视图">{tabs.map(([tab, Icon]) => (
        <Link key={tab} to={experimentHref(project, id, tab)} className={tab === view ? 'current' : undefined}
          aria-current={tab === view ? 'page' : undefined}><Icon size={16} />{views[tab]}</Link>
      ))}</nav>
    </div>
    <div className="workspace-body comparison-body" data-view={view}>
      {view === 'quality' && <QualityTable rows={rows} detail={detail} comparison={data}
        to={(caseId) => experimentHref(project, id, 'quality', caseId)} renderEvidence={(row) => (
          <div className="evidence-body" key={row.id}>
            <div className="comparison-case-actions">
              <Status value={row.status} />
              <CaseWorkflowLink project={project} experiment={id} caseId={row.id}
                regressed={row.pair.change === 'regressed'} />
            </div>
            <h3 className="comparison-question">{row.title}</h3>
            <p className="comparison-expected">预期回答 · {row.expected}</p>
            <div className="answers">
              <JudgedOutput label="改动前回答" name={versionName(baseline)} result={row.pair.baseline} sources={suite.sources} />
              <JudgedOutput label="改动后回答" name={versionName(candidate)} result={row.pair.candidate} sources={suite.sources} />
            </div>
            {row.excerpt && <button type="button" className="quote" onClick={() => setSource(row.excerpt ?? null)}>
              <span><BookOpen size={14} />{row.excerpt.title} · {row.page}<ArrowUpRight size={14} /></span>
              <q>{row.excerpt.text}</q>
            </button>}
            {row.criterion && <p className="judgement">{row.criterion.condition}</p>}
            {row.pair.candidate.attempt && <AttemptEvidence project={project} experiment={id}
              version={candidate.id} caseId={row.id} attempt={row.pair.candidate.attempt.attempt} />}
          </div>
        )} />}
      {view === 'schema' && <SampleFields fields={fields} rows={sample} expectedLabel="预期回答"
        to={(caseId) => experimentHref(project, id, 'quality', caseId)} openSource={(row) => setSource(row.excerpt ?? null)} />}
      {view === 'lineage' && <LineageGraph detail={detail} entries={lineage}
        to={(node) => experimentHref(project, id, 'lineage', node)} renderDetail={describeNode} />}
    </div>
    {source && <Modal title="原文摘录" close={() => setSource(null)}>
      <div className="source-paper comparison-source">
        <div className="document-meta"><FileText size={17} />评测用的原文<span>{pageLabel(source.page)}</span></div>
        <h3>{source.title}</h3>
        <p className="document-line">{source.text}</p>
        <details className="record-details">
          <summary>技术记录</summary>
          <dl>
            <div><dt>资料记录</dt><dd><code>{source.source_id} / {source.version_id}</code></dd></div>
            <div><dt>摘录校验值</dt><dd><CopyValue value={source.sha256} label="摘录校验值" /></dd></div>
          </dl>
        </details>
        {view !== 'lineage' && <Link className="text-link" to={experimentHref(project, id, 'lineage', 'source')}
          onClick={() => setSource(null)}>查看资料与记录<ArrowUpRight size={14} /></Link>}
      </div>
    </Modal>}
  </>
}

export function ProjectExperiments({ route, visible }: { route: ExperimentRoute; visible: boolean }) {
  return route.id ? <ReadComparison route={route} visible={visible} /> : <ExperimentDirectory project={route.project} />
}
