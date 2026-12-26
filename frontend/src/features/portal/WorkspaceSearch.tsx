import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { listScenarios, listScenarioVersions, listSuiteVersions, ProjectRequestError } from '@/api/client'
import { readPublishedScenario } from './publishedScenarios'
import { scenarioHref } from './shared'
import { workspaceHref, workspaceNavigation, workspaceText, type WorkspaceLanguage } from './workspaceNavigation'
import { testSetHref } from './testSets'

const scenarioLimit = 4
const resultLimit = 30

async function loadPublishedCases(project: string, signal: AbortSignal) {
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(8_000)])
  const plans = await listScenarios(project, bounded)
  const cases = []
  let failed = 0
  for (const plan of plans.slice(0, scenarioLimit)) {
    try {
      const versions = await listScenarioVersions(project, plan.id, bounded)
      const newest = versions.reduce<(typeof versions)[number] | undefined>(
        (latest, item) => !latest || item.version > latest.version ? item : latest, undefined)
      if (!newest) continue
      const record = await readPublishedScenario(project, plan.id, newest.version, bounded)
      for (const item of record.snapshot.cases) {
        cases.push({
          id: item.id, title: item.input_text, scenario: plan.id, version: record.version,
          plan: record.snapshot.name, suite: record.snapshot.suite_id, suiteVersion: record.snapshot.suite_version_id,
        })
      }
    } catch (error) {
      if (signal.aborted || error instanceof ProjectRequestError && [401, 403].includes(error.status)) throw error
      if (bounded.aborted) {
        failed++
        break
      }
      failed++
    }
  }
  return { cases, failed }
}

type Result = { key: string; title: string; group: string; href: string }
const fold = (text: string) => text.normalize('NFKC').trim().toLowerCase()

export function WorkspaceSearch({ project, language, select }: {
  project?: string; language: WorkspaceLanguage; select: () => void
}) {
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  const input = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  const [value, setValue] = useState('')
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1)
  const navigate = useNavigate()
  const id = useId()
  const term = fold(query)
  const index = useQuery({
    queryKey: ['workspace-published-cases', project],
    queryFn: ({ signal }) => loadPublishedCases(project!, signal),
    enabled: Boolean(project && term),
    staleTime: 0, gcTime: 0, retry: false,
  })
  const sets = useQuery({
    queryKey: ['workspace-test-set-search', project],
    queryFn: ({ signal }) => listSuiteVersions(project!, signal),
    enabled: Boolean(project && term), staleTime: 0, gcTime: 0, retry: false,
  })
  const pages: Result[] = project ? workspaceNavigation.flatMap(group => group.items.flatMap(item =>
    'href' in item && [item.zh, item.en, group.zh, group.en].some(label => fold(label).includes(term))
      ? [{ key: item.id, title: t(item.zh, item.en), group: t(group.zh, group.en),
          href: workspaceHref(item.href(project), language) }]
      : [])) : []
  const matches = project && term && index.isSuccess && !index.isFetching
    ? index.data.cases.filter(item => [item.id, item.title, item.plan, item.suite, item.suiteVersion]
      .some(label => fold(label).includes(term))) : []
  const setMatches: Result[] = project && term && sets.isSuccess && !sets.isFetching ? sets.data.filter(item =>
    [item.suite_id, item.version_id, item.title].some(label => fold(label).includes(term))).slice(0, resultLimit).map(item => ({
      key: JSON.stringify(['set', project, item.suite_id, item.version_id]), title: item.title,
      group: t('评测集', 'Test set') + ' · ' + item.suite_id + ' / ' + item.version_id,
      href: workspaceHref(testSetHref(project, item.suite_id, item.version_id), language),
    })) : []
  const results = pages.concat(setMatches, matches.slice(0, resultLimit).map(item => {
    const route = scenarioHref({ project: project!, id: item.scenario, version: item.version, cases: true })
    const target = route + '?' + new URLSearchParams({ case: item.id })
    return {
      key: JSON.stringify([project, item.scenario, item.version, item.id]),
      title: item.id + ' · ' + item.title,
      group: item.plan + ' · v' + item.version + ' · ' + item.suite + ' / ' + item.suiteVersion,
      href: workspaceHref(target, language),
    }
  }))
  const option = active < results.length ? active : -1
  useEffect(() => {
    if (option >= 0) document.getElementById(id + '-' + option)?.scrollIntoView({ block: 'nearest' })
  }, [id, option])

  function update(text: string) {
    setQuery(text)
    setActive(-1)
  }

  return <>
    <label className="workspace-search-field">
      <Search aria-hidden="true" />
      <input type="search" role="combobox" aria-label={t('搜索工作空间', 'Search workspace')}
        ref={input} autoFocus value={value} aria-expanded="true" aria-controls={id} aria-autocomplete="list"
        aria-activedescendant={option >= 0 ? id + '-' + option : undefined}
        placeholder={t('输入模块名称或题号', 'Search pages or a case ID')}
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={event => { composing.current = false; update(event.currentTarget.value) }}
        onChange={event => {
          setValue(event.target.value)
          if (!composing.current) update(event.target.value)
        }}
        onKeyDown={event => {
          if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229 || !results.length) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const next = option < 0 ? (event.key === 'ArrowDown' ? 0 : results.length - 1)
              : (option + (event.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length
            setActive(next)
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            select()
            void navigate(results[Math.max(option, 0)].href)
          }
        }} />
    </label>
    <p className="workspace-search-scope">{project
      ? t('题目范围：项目 ' + project + ' 的前四个场景的最新发布版本。草稿、其他版本和项目不在范围内。',
        'Case scope: the latest published versions of the first four scenarios in ' + project +
        '. Drafts, other versions and other projects are out of scope.')
      : t('请打开有权访问的项目后搜索。', 'Open an accessible project to search.')}</p>
    <div id={id} className="workspace-search-results" role="listbox" aria-label={t('搜索结果', 'Search results')}>
      {results.map((result, i) => <Link key={result.key} id={id + '-' + i} to={result.href}
        role="option" tabIndex={-1} aria-selected={i === option} onClick={select}>
        <span><strong>{result.title}</strong>{result.group && <small>{result.group}</small>}</span>
        <ArrowUpRight aria-hidden="true" />
      </Link>)}
    </div>
    {project && term && sets.isError && <p role="status">
      {t('未能搜索评测集版本。', 'Unable to search published test sets.')}{' '}
      <button type="button" className="text-link" onClick={() => { void sets.refetch(); input.current?.focus() }}>
        {t('重试', 'Retry')}</button>
    </p>}
    {project && term && (index.isFetching ? <p role="status">{t('正在读取题目…', 'Loading cases…')}</p>
      : index.isError || index.data?.failed ? <p role="status">
        {t('部分或全部题目未能读取，本次搜索覆盖不完整。', 'Some or all cases could not be loaded. Coverage is incomplete.')}{' '}
        <button className="text-link" type="button" onClick={() => { void index.refetch(); input.current?.focus() }}>
          {t('重试', 'Retry')}
        </button>
      </p> : index.isSuccess && !matches.length
        ? <p role="status">{t('已读取范围内没有匹配题目。', 'No matching cases in the loaded scope.')}</p> : null)}
    {matches.length > resultLimit && <p role="status">
      {t('仅显示前 30 道匹配题目，请缩小搜索范围。', 'Showing the first 30 matching cases. Narrow your search for more specific results.')}
    </p>}
  </>
}
