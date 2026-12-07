import type { Field, GaugeChange } from '../core/types'

export const datumOptions = ['不校正', '安装簿差值', '同水面比对'] as const
export type DatumBasis = (typeof datumOptions)[number]

export const gaugeFields: Field[] = [
  { key: 'minute', label: '换尺时刻（自开闸起）', type: 'number', unit: '分钟', min: 0, max: 240, step: 0.1 },
  { key: 'logOffset', label: '安装簿差值（新尺 − 旧尺）', type: 'number', unit: 'mm', min: -100, max: 100, step: 0.1 },
  { key: 'oldReading', label: '同水面旧尺读数', type: 'number', unit: 'mm', min: 0, max: 500, step: 0.1 },
  { key: 'newReading', label: '同水面新尺读数', type: 'number', unit: 'mm', min: 0, max: 500, step: 0.1 },
]

export const seedGauges: GaugeChange[] = [
  { id: 'G04', minute: 4, logOffset: 2, oldReading: 100, newReading: 103, note: '第四分钟换尺：安装簿记新尺多读 2 mm，同水面旧尺 100、新尺 103 mm。' },
]

export function blankGauge(): GaugeChange {
  return { id: '', minute: '', logOffset: '', oldReading: '', newReading: '', note: '' }
}

export function asDatum(value: unknown): DatumBasis {
  return datumOptions.includes(value as DatumBasis) ? (value as DatumBasis) : '不校正'
}

/** 单次换尺在指定依据下的差值（新尺 − 旧尺，mm）；依据未登记时返回 undefined。 */
export function gaugeOffset(change: GaugeChange, datum: DatumBasis): number | undefined {
  if (datum === '安装簿差值') return change.logOffset === '' ? undefined : Number(change.logOffset)
  if (datum === '同水面比对') {
    if (change.oldReading === '' || change.newReading === '') return undefined
    return Number(change.newReading) - Number(change.oldReading)
  }
  return 0
}

export function validateGauge(change: GaugeChange): string {
  if (change.minute === '' || !Number.isFinite(change.minute)) return '请填写换尺时刻。'
  if (change.minute < 0 || change.minute > 240) return '换尺时刻应在 0–240 分钟之间。'
  const optional: [number | '', string, number, number][] = [
    [change.logOffset, '安装簿差值', -100, 100],
    [change.oldReading, '同水面旧尺读数', 0, 500],
    [change.newReading, '同水面新尺读数', 0, 500],
  ]
  for (const [value, label, min, max] of optional) {
    if (value !== '' && (!Number.isFinite(value) || value < min || value > max)) return `${label}应在 ${min}–${max} 之间。`
  }
  if (change.logOffset === '' && (change.oldReading === '' || change.newReading === '')) {
    return '请至少登记安装簿差值，或同水面旧尺与新尺读数。'
  }
  return ''
}

export type ChainLink = { change: GaugeChange; minute: number; offset: number | undefined; cumulative: number | undefined }

/**
 * 把登记的换尺按时刻排序并接龙回首尺。同一时刻只保留先登记的一次，
 * 重试登记不会重复扣差值；某一环依据缺失时，其后的累计差值标记为缺失。
 */
export function buildChain(changes: GaugeChange[], datum: DatumBasis): ChainLink[] {
  const sorted = [...changes]
    .filter(change => change.minute !== '' && Number.isFinite(change.minute))
    .sort((a, b) => Number(a.minute) - Number(b.minute))
  const seen = new Set<number>()
  const chain: ChainLink[] = []
  let cumulative = 0
  let broken = false
  for (const change of sorted) {
    const minute = Number(change.minute)
    if (seen.has(minute)) continue
    seen.add(minute)
    const offset = gaugeOffset(change, datum)
    if (offset === undefined) broken = true
    else cumulative += offset
    chain.push({ change, minute, offset, cumulative: broken ? undefined : cumulative })
  }
  return chain
}

/** 读数采样时刻适用的校正：换尺时刻当次读数仍记旧尺，其后的读数按链接管。 */
export function correctionAt(chain: ChainLink[], minute: number): { offset: number; blocked: boolean; links: ChainLink[] } {
  const links = chain.filter(link => link.minute < minute)
  const blocked = links.some(link => link.offset === undefined)
  const offset = blocked ? 0 : links.reduce((sum, link) => sum + (link.offset ?? 0), 0)
  return { offset, blocked, links }
}

export function describeGauge(change: GaugeChange): string {
  const log = change.logOffset === '' ? '安装簿未登记' : `安装簿 ${change.logOffset} mm`
  const pair = change.oldReading === '' || change.newReading === ''
    ? '同水面未登记'
    : `同水面 ${change.oldReading}→${change.newReading} mm（差 ${Number(change.newReading) - Number(change.oldReading)} mm）`
  return `第 ${change.minute} 分钟换尺 · ${log} · ${pair}`
}
