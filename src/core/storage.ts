import { meta } from './workspace'
import { seedGauges } from '../domain/gauges'
import type { GaugeChange, State } from './types'

const key = meta.slug + ':workspace:v1'

function readGauges(data: { gauges?: unknown }): GaugeChange[] {
  if (!Array.isArray(data.gauges)) return structuredClone(seedGauges)
  return data.gauges.filter(gauge => gauge && typeof gauge === 'object' && Number.isFinite(Number(gauge.minute)))
}

export function readState(): State | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
    if (!['operator', 'reviewer', 'reader'].includes(data.role)) return
    return { ...data, gauges: readGauges(data) }
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
