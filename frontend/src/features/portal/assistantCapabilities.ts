import type {
  CapabilityItem,
  MemberAccess,
  ProjectDetail,
  VersionCapabilities,
  VersionConnection,
} from '../../api/client.ts'

export type BadgeTone = 'ok' | 'warm' | 'bad' | ''

export type StatusBadge = {
  label: string
  tone: BadgeTone
}

export type ChecklistRow = {
  id: 'connection' | 'access' | 'answer_citation' | 'execution_steps' | 'timing' | 'usage_cost' | 'business_receipt'
  label: string
  value: string
  weak: boolean
}

export type EvidenceFact = {
  id: string
  label: string
  value: string
  sourceLabel: string
  detail: string
  weak: boolean
  sourcePath?: string | null
}

export function matchesVersionConnection(
  connection: VersionConnection | undefined,
  projectId: string,
  agentId: string,
  versionId: string,
): boolean {
  const reg = connection?.registration
  if (!reg) return false
  return (
    reg.project_id === projectId &&
    reg.agent_id === agentId &&
    reg.version_id === versionId
  )
}

export function matchesRegisteredConnection(
  connection: VersionConnection | undefined, project: string, version: ProjectDetail['versions'][number],
) {
  if (!connection || !matchesVersionConnection(connection, project, version.agent_id, version.id)) return false
  const { registration } = connection
  return registration.build_sha256 === version.build_sha256 && registration.environment_id === version.environment_id
}

export function formatCapabilityDate(iso: string | null | undefined, english: boolean): string {
  if (!iso) return english ? 'No checks yet' : '暂无检查记录'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function roleLabel(role: MemberAccess['role'], english: boolean): string {
  if (role === 'admin') return english ? 'Project admin' : '项目管理员'
  if (role === 'member') return english ? 'Project member' : '项目成员'
  return english ? 'Read-only member' : '只读成员'
}

export function checkSourceLabel(
  source: VersionCapabilities['latest_check_source'],
  english: boolean,
): string {
  if (source === 'connection_check') return english ? 'Connection check' : '连接配置核对'
  if (source === 'local_smoke_receipt') return english ? 'Local smoke receipt' : '本机冒烟回执'
  return english ? 'None recorded' : '尚未检查'
}

export function capabilitySourceLabel(source: CapabilityItem['source'], english: boolean): string {
  switch (source) {
    case 'registration':
      return english ? 'Version registration' : '版本登记'
    case 'connection_check':
      return english ? 'Connection check' : '连接核对记录'
    case 'local_smoke_receipt':
      return english ? 'Local smoke worker' : '本机冒烟 Worker 回执'
    case 'experiment_output':
      return english ? 'Frozen experiment output' : '同构建冻结实验输出'
    case 'attempt_evidence':
      return english ? 'Attempt step evidence' : '同构建执行步骤证据'
    case 'none':
      return english ? 'Not yet observed' : '尚未观测'
  }
}

export function readinessBadge(
  readiness: VersionCapabilities['readiness'],
  english: boolean,
): StatusBadge {
  switch (readiness) {
    case 'local_execution_verified':
      return {
        label: english ? 'Local smoke verified' : '已核实本机冒烟',
        tone: 'ok',
      }
    case 'configuration_ready':
      return {
        label: english ? 'Local config ready' : '配置可本机试跑',
        tone: '',
      }
    case 'import_only':
      return {
        label: english ? 'Historical / import only' : '仅导入/历史',
        tone: 'warm',
      }
    case 'unsupported_entry':
      return {
        label: english ? 'External / unknown entry' : '外部/未知入口',
        tone: 'warm',
      }
    case 'unsupported_credentials':
      return {
        label: english ? 'Credentials unsupported locally' : '含凭据暂不支持',
        tone: 'bad',
      }
  }
}

export function accessBadge(access: MemberAccess, english: boolean): StatusBadge {
  switch (access.status) {
    case 'ready_to_run':
      return {
        label: english ? 'Can check & run smoke' : '可核对并本机试跑',
        tone: 'ok',
      }
    case 'readonly_role':
      return {
        label: english ? 'View evidence only' : '仅可查看依据',
        tone: 'warm',
      }
    case 'historical_only':
      return {
        label: english ? 'Historical review only' : '仅复查历史记录',
        tone: 'warm',
      }
    case 'unsupported_version':
      return {
        label: english ? 'Not runnable locally' : '暂不可本机试跑',
        tone: 'warm',
      }
  }
}

export function accessExplanation(
  access: MemberAccess,
  readiness: VersionCapabilities['readiness'],
  english: boolean,
): { reason: string; nextStep: string } {
  if (!english) {
    return { reason: access.reason, nextStep: access.next_step }
  }
  switch (access.status) {
    case 'readonly_role':
      return {
        reason: 'Your project role is read-only. You can inspect version capabilities and historical records, but cannot trigger connection checks or local smoke runs.',
        nextStep: 'Review existing evidence or use no-setup "Check existing answer". Ask a project admin to grant write access if you need to run checks.',
      }
    case 'historical_only':
      return {
        reason: 'This version is registered in historical/import review mode and does not launch new local smoke runs.',
        nextStep: 'Run a connection record check, inspect historical experiment comparisons, or select another runnable version.',
      }
    case 'unsupported_version':
      return {
        reason:
          readiness === 'unsupported_entry'
            ? 'This version points to an external or unknown entry. Live external model calls are not enabled in this stage.'
            : 'The built-in local smoke entry only supports credential-free registrations.',
        nextStep: 'You can record a connection check, use "Check existing answer", or switch to a credential-free built-in local version.',
      }
    case 'ready_to_run':
      return {
        reason: 'You have project write permission and this version meets built-in local smoke criteria (local worker smoke only, not an external model call).',
        nextStep: 'Run a connection check to record current evidence, or create a local smoke run draft.',
      }
  }
}

function findCapability(items: CapabilityItem[], key: CapabilityItem['key']): CapabilityItem | undefined {
  return items.find((item) => item.key === key)
}

function capabilityStatusText(status: CapabilityItem['status'] | undefined, english: boolean): string {
  switch (status) {
    case 'available':
      return english ? 'Available' : '已观测'
    case 'partial':
      return english ? 'Partial' : '部分已核对'
    case 'unavailable':
      return english ? 'Unavailable' : '不可采集'
    default:
      return english ? 'Unknown' : '未知'
  }
}

function englishCapabilityDetail(item: CapabilityItem, readiness: VersionCapabilities['readiness']): string {
  switch (item.key) {
    case 'answer':
      if (item.status === 'available') {
        return 'Observed real answer outputs from frozen experiments matching this exact project, version, and build digest.'
      }
      if (readiness === 'local_execution_verified') {
        return 'Local smoke receipts only verify input length and SHA-256 digest; no experiment answer text has been observed for this build yet.'
      }
      if (readiness === 'import_only') {
        return 'Registered for historical review, with no imported answer outputs matching this build yet.'
      }
      return 'No real answer outputs have been observed for this version yet.'
    case 'citation':
      if (item.status === 'available') {
        return 'Matched experiment answer outputs include explicit source page citations.'
      }
      if (item.status === 'unavailable') {
        return 'Observed experiment answer outputs contain no source page citations.'
      }
      return 'No citation records have been observed for this version yet.'
    case 'execution_steps':
      if (item.status === 'available') {
        return 'Verified execution step evidence is stored for this exact build.'
      }
      if (item.status === 'unavailable') {
        return 'Stored step evidence failed integrity verification and cannot reconstruct internal steps.'
      }
      if (readiness === 'import_only') {
        return 'No internal execution steps were collected for this historical import.'
      }
      if (readiness === 'unsupported_entry') {
        return 'No internal execution steps were collected for this external or unverified entry.'
      }
      return 'No internal execution step events were collected; internal retrieval or rerank steps cannot be inferred.'
    case 'timing':
      if (item.status === 'available' && item.source === 'attempt_evidence') {
        return 'Step durations were observed from verified execution step evidence.'
      }
      if (item.status === 'available' && item.source === 'local_smoke_receipt') {
        return 'Local smoke worker attempt timestamps were observed (local smoke only, not external model latency).'
      }
      return 'No local smoke or step-level timing records have been observed yet.'
    case 'usage':
      return 'Stored contracts and evidence do not include model token usage; unknown values are never fabricated.'
    case 'cost':
      return 'Model usage and unit pricing are not collected; cost remains unknown without estimation.'
    case 'business_receipt':
      if (item.status === 'available') {
        return 'Verified built-in local smoke worker receipt (character count and input digest only, not an external model or business receipt).'
      }
      if (item.status === 'partial') {
        return 'Configuration check receipt recorded; a successful local worker execution receipt is still pending.'
      }
      if (readiness === 'import_only') {
        return 'Historical review version does not trigger new calls or produce live execution receipts.'
      }
      if (readiness === 'unsupported_credentials') {
        return 'Built-in local smoke entry does not run credentialed registrations.'
      }
      if (readiness === 'unsupported_entry') {
        return 'External or unknown entry is not connected for live execution; no business receipt is available.'
      }
      return 'Configuration matches local smoke rules, but no connection check or local smoke receipt exists yet.'
  }
}

export function buildChecklistRows(connection: VersionConnection, english: boolean): ChecklistRow[] {
  const { access, capabilities } = connection
  const answer = findCapability(capabilities.items, 'answer')
  const citation = findCapability(capabilities.items, 'citation')
  const steps = findCapability(capabilities.items, 'execution_steps')
  const timing = findCapability(capabilities.items, 'timing')
  const usage = findCapability(capabilities.items, 'usage')
  const cost = findCapability(capabilities.items, 'cost')
  const receipt = findCapability(capabilities.items, 'business_receipt')

  const ready = readinessBadge(capabilities.readiness, english)
  const perm = accessBadge(access, english)

  let answerCitationValue: string
  let answerCitationWeak = true
  if (answer?.status === 'available' && citation?.status === 'available') {
    answerCitationValue = english ? 'Answer & citation observed' : '已有回答与引用'
    answerCitationWeak = false
  } else if (answer?.status === 'available') {
    answerCitationValue = english ? 'Answer only (no citation)' : '仅有回答，未见引用'
    answerCitationWeak = true
  } else {
    answerCitationValue = english ? 'Not yet observed' : '尚未观测'
    answerCitationWeak = true
  }

  let stepsValue: string
  let stepsWeak = true
  if (steps?.status === 'available') {
    stepsValue = english ? 'Step evidence collected' : '已采集步骤证据'
    stepsWeak = false
  } else if (steps?.status === 'unavailable') {
    stepsValue = english ? 'Evidence damaged' : '证据校验异常'
  } else {
    stepsValue = english ? 'Unknown (no inference)' : '未采集（不推断内部步骤）'
  }

  let timingValue: string
  let timingWeak = true
  if (timing?.status === 'available') {
    timingValue =
      timing.source === 'local_smoke_receipt'
        ? english
          ? 'Local smoke timing only'
          : '仅有本机冒烟耗时'
        : english
          ? 'Step timing observed'
          : '已观测步骤耗时'
    timingWeak = timing.source === 'local_smoke_receipt'
  } else {
    timingValue = english ? 'Unknown' : '未知'
  }

  const usageCostAvailable = usage?.status === 'available' && cost?.status === 'available'
  const usageCostValue = usageCostAvailable
    ? english
      ? 'Usage & cost recorded'
      : '已记录用量与费用'
    : english
      ? 'Unknown (not collected)'
      : '未知（未采集）'

  let receiptValue: string
  let receiptWeak = true
  if (receipt?.status === 'available') {
    receiptValue = english ? 'Local smoke receipt verified' : '已核实本机冒烟回执'
    receiptWeak = false
  } else if (receipt?.status === 'partial') {
    receiptValue = english ? 'Config checked only' : '仅配置核对，缺冒烟回执'
  } else if (receipt?.status === 'unavailable') {
    receiptValue = english ? 'Unavailable for this mode' : '此模式无运行回执'
  } else {
    receiptValue = english ? 'Not yet verified' : '暂无执行回执'
  }

  return [
    {
      id: 'connection',
      label: english ? 'Readiness & entry' : '就绪与接入',
      value: ready.label,
      weak: ready.tone !== 'ok',
    },
    {
      id: 'access',
      label: english ? 'Your access' : '当前成员权限',
      value: `${roleLabel(access.role, english)} · ${perm.label}`,
      weak: !access.can_run_local_smoke,
    },
    {
      id: 'answer_citation',
      label: english ? 'Answer & citation' : '回答与引用',
      value: answerCitationValue,
      weak: answerCitationWeak,
    },
    {
      id: 'execution_steps',
      label: english ? 'Execution steps' : '执行过程',
      value: stepsValue,
      weak: stepsWeak,
    },
    {
      id: 'timing',
      label: english ? 'Timing' : '执行耗时',
      value: timingValue,
      weak: timingWeak,
    },
    {
      id: 'usage_cost',
      label: english ? 'Usage & cost' : '用量与费用',
      value: usageCostValue,
      weak: !usageCostAvailable,
    },
    {
      id: 'business_receipt',
      label: english ? 'Business / smoke receipt' : '业务与冒烟回执',
      value: receiptValue,
      weak: receiptWeak,
    },
  ]
}

const capabilityLabels: Record<CapabilityItem['key'], [string, string]> = {
  answer: ['回答内容', 'Answer content'],
  citation: ['引用依据', 'Citations'],
  execution_steps: ['执行过程', 'Execution steps'],
  timing: ['执行耗时', 'Timing'],
  usage: ['模型用量', 'Model usage'],
  cost: ['费用估算', 'Cost estimate'],
  business_receipt: ['业务与冒烟回执', 'Business / smoke receipt'],
}

export function buildEvidenceFacts(connection: VersionConnection, english: boolean): EvidenceFact[] {
  const { access, capabilities } = connection
  const perm = accessBadge(access, english)
  const explained = accessExplanation(access, capabilities.readiness, english)
  const facts: EvidenceFact[] = [
    {
      id: 'member_access',
      label: english ? 'Member permission' : '当前成员权限',
      value: `${roleLabel(access.role, english)} · ${perm.label}`,
      sourceLabel: english ? 'Project membership' : '项目成员授权',
      detail: `${explained.reason} ${explained.nextStep}`,
      weak: !access.can_run_local_smoke,
      sourcePath: connection.registration.source_path,
    },
  ]

  for (const item of capabilities.items) {
    const [zhLabel, enLabel] = capabilityLabels[item.key]
    facts.push({
      id: item.key,
      label: english ? enLabel : zhLabel,
      value: capabilityStatusText(item.status, english),
      sourceLabel: capabilitySourceLabel(item.source, english),
      detail: english ? englishCapabilityDetail(item, capabilities.readiness) : item.basis,
      weak: item.status !== 'available',
      sourcePath: item.source_path ?? null,
    })
  }
  return facts
}

export function createConnectionCheckId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
