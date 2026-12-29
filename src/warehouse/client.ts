import { apiRequest, fetchDemoToken, RiskEngineApiError } from '../services/riskEngineApi'

export type Site = {
  id: string; name: string; value: number; capacity: number; position: [number, number]
  jurisdiction?: string; storage_class?: string
}
export type Caps = Record<string, number>
export type Entry = { reference: string; sku: string; units: number; event: string; match: string; location?: string }
export type Stage = {
  agent: string; ms: number; source: string; message: string; at: string
  locations?: string[]; model?: string; reason?: string; action?: string; evidence?: string; model_ms?: number
}
export type QueueSplit = { urgent: number; express: number; standard: number }
type Stock = {
  holds?: { ref: string; units: number }[]; held?: number; outside_hold?: number
  priorities?: string[]; evidence_request?: string
  sku: string; expected: number; counted: number; adjusted: number; gap: number; remaining: number;
  matches: {ref: string; proof: string; units: number; event: string}[]; conflicts: string[]
}
export type WarehouseItem = {
  sku: string; item: string; units: number; unit_cost: number; invoice: string; owner: string; location?: string
}
export type Incident = {
  policy?: 'deadline' | 'balanced'; rationale?: string; service?: QueueSplit
  alternatives?: Record<'deadline' | 'balanced', QueueSplit>
  evidence_request?: string; disputed?: string[]
  original: number; value: number; site: string; version: number; approved: boolean; approved_by?: string;
  caps: Caps; allocation: Caps; demand: number; uncovered: number; limit: number; days: number | null;
  stock: (WarehouseItem & {
           remaining: number; amount: number; movements: {units:number; time:string; ref:string; proof:string; confirmed_at?:string}[] })[]
}
export type Exercise = {
  opening_stock?: WarehouseItem[]; alarm_zone?: string | null
  operator: string; fire_site: string; count_site: string; alarm: string
  orders: QueueSplit; demand: number; backlog_limit: number; max_replans: number; products: number; owners: number
}
export type Run = {
  exercise: Exercise
  id: string; revision: number; sites: Site[]; records: Entry[]; imported: boolean; reviewed: boolean;
  stock: Stock; incident: Incident | null; tasks: string[];
  drafts?: {to:string; message:string}[]; checklist?: string[]
  timeline: {agents?:Stage[]; service?:QueueSplit; action?: string; at: string; title: string; detail: string; actor: string; caps: Caps}[]
}
export type Change = {action:'import'; csv:string} | {action:'incident'|'approve'|'investigate'} | {action:'replan'; capacities:Caps}

export const siteFor = (run: Run, id: string) => run.sites.find(site => site.id === id)!
export const backups = (run: Run) => run.sites.filter(s => s.id !== run.exercise.fire_site && s.capacity > 0)
export const spareSlots = (run: Run) => backups(run).reduce((sum, s) => sum + s.capacity, 0)

export function sourceLabel(source: string, model?: string, reason?: string) {
  if (source === 'fallback') return 'Fallback · ' + (reason || 'provider unavailable')
  if (source === 'tool') return 'Tool'
  if (source === 'records') return 'Saved records'
  if (source === 'rules') return 'Rules only'
  return model ? 'Live · ' + source + ' · ' + model : source
}

export const money = (n:number) => 'AED ' + n.toLocaleString('en-US')
export const units = (n:number) => n.toLocaleString('en-US')
export const days = (n: number | null) => n === null ? 'No growth' : Number(n.toFixed(2))+' days'
export const status = (n:number) => n === 0 ? 'balanced' : n > 0 ? 'short' : 'over'
export const base = import.meta.env.VITE_WAREHOUSE_API_URL || (typeof window !== 'undefined' ? window.location.origin : '')
const options = { apiBaseUrl: base, timeoutMs: 12500 }
const root = '/api/warehouse'
const key = 'riskengine-v2'
let session: Promise<Run> | undefined
let token = ''
export type Role = 'COMMANDER' | 'OBSERVER'
let currentRole: Role = 'COMMANDER'
export const tenantId = () => localStorage.getItem(key+'-tenant') ?? ''
export async function signIn(role: Role = currentRole) {
  let tenant = localStorage.getItem(key+'-tenant')
  if (!tenant) {
    tenant = 'demo-' + crypto.randomUUID()
    localStorage.setItem(key+'-tenant',tenant)
  }
  const login = await fetchDemoToken(role, tenant, 'demo-'+role.toLowerCase(),options)
  currentRole = role
  token = login.access_token
}
async function request<T>(path:string,body?:unknown): Promise<T> {
  const call = () => apiRequest<T>(root+path,{method:body?'POST':'GET',token,body},options)
  try { return await call() }
  catch(e) {
    if ((e as {status:number}).status !== 401) throw e
    await signIn()
    return call()
  }
}
export async function start(): Promise<Run> {
  const run = await request<Run>('/runs',{})
  localStorage.setItem(key,run.id)
  return run
}
export const refresh = (id:string) => request<Run>('/runs/'+id)
export function loadRun() {
  session ??= signIn('COMMANDER').then(async () => {
    const id = localStorage.getItem(key)
    if (id) {
      try { return await refresh(id) }
      catch(e) { if ((e as {status:number}).status !== 404) throw e }
    }
    return start()
  }).finally(()=>{session=undefined})
  return session
}
export async function readProgress(response: Response, onStage: (stage: Stage) => void): Promise<Run> {
  if (!response.ok) {
    const raw = await response.json().catch(() => ({}))
    const detail = typeof raw.detail === 'string' ? raw.detail : 'The action could not be saved. Review the records and retry.'
    throw new RiskEngineApiError(detail, response.status, detail)
  }
  if (!response.headers.get('content-type')?.includes('application/x-ndjson')) return response.json()
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader()
  if (!reader) throw new Error('No update stream. Refresh to check the saved decision.')
  let buffer = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += value ?? ''
      const lines = buffer.split('\n')
      buffer = done ? '' : lines.pop()!
      for (const line of lines) {
        if (!line.trim()) continue
        const event = JSON.parse(line)
        if (event.type === 'stage') onStage(event.stage)
        if (event.type === 'error') throw new RiskEngineApiError(event.message, event.status, event.message)
        if (event.type === 'result') return event.run
      }
      if (done) throw new Error('Stream interrupted. Refresh to check the saved decision before retrying.')
    }
  } finally { reader.releaseLock() }
}

export async function submit(run: Run, change: Change, onStage: (stage: Stage) => void) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 32000)
  const send = () => fetch(base + root + '/runs/' + run.id, {
    method: 'POST', signal: ctrl.signal,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/x-ndjson', 'Content-Type': 'application/json' },
    body: JSON.stringify({revision:run.revision,...change}),
  })
  try {
    let response = await send()
    if (response.status === 401) { await signIn(); response = await send() }
    return await readProgress(response, onStage)
  } finally { clearTimeout(timer) }
}

export const interpret = (text:string, run: Run) =>
  request<{site:string; slots:number; provider:string; reason?:string; model?:string} | {answer:string; provider:string}>('/interpret',
    {text, run_id:run.id, revision:run.revision})
