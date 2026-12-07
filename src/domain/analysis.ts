import type { GaugeChange, Item, Parameters, Result } from '../core/types'
import { asDatum, buildChain, correctionAt, gaugeOffset, type ChainLink, type DatumBasis } from './gauges'

const number = (value: string | number | undefined, fallback: number, min: number, max: number) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback
}
const format = (value: number) => value.toFixed(1)
const trim = (value: number) => String(Number(value.toFixed(1)))
const signed = (value: number) => (value > 0 ? '+' : '') + format(value)

export function evaluate(items: Item[], parameters: Parameters, gauges: GaugeChange[] = []): Result {
  const zero = number(parameters.zero, 95, 0, 3000)
  const exponent = parameters.shape === '90° 三角堰' ? 2.5 : 1.5
  const coefficient = number(parameters.coefficient, 0.6, 0.01, 8)
  const error = number(parameters.error, 2, 0, 20)
  const upperHead = number(parameters.calibrated, 80, 5, 250)
  const maxGap = number(parameters.maxGap, 5, 0.1, 30)
  const datum = asDatum(parameters.datum)
  const correcting = datum !== '不校正' && gauges.length > 0
  const flow = (head: number) => coefficient * (Math.max(0, head) / 1000) ** exponent * 1000

  const compute = (chain: ChainLink[], active: DatumBasis) => {
    const observations = items.map(item => {
      const minute = number(item.values.minute, 0, 0, 240)
      const rawStage = number(item.values.stage, 0, 0, 500)
      const fix = correctionAt(chain, minute)
      const stage = rawStage - fix.offset
      return { item, minute, rawStage, stage, fix, head: Math.max(0, stage - zero) }
    }).sort((a, b) => a.minute - b.minute)
    const counts = new Map<number, number>()
    for (const row of observations) counts.set(row.minute, (counts.get(row.minute) ?? 0) + 1)

    const evaluated = observations.map(row => {
      const duplicate = (counts.get(row.minute) ?? 0) > 1
      const reason = row.fix.blocked ? '换尺依据缺失，无法接回首尺' : duplicate ? '同分钟多次读数，须确定有效读数' : row.item.values.flag !== '有效' ? '水面波动待复测' : row.head + error > upperHead ? '水头误差上缘超出率定区间' : ''
      return { ...row, reason, flow: flow(row.head), low: flow(row.head - error), high: flow(row.head + error) }
    })

    let volume = 0
    let lowVolume = 0
    let highVolume = 0
    let sections = 0
    let omitted = 0
    let paused = 0
    const findings = evaluated.map((row, index) => {
      const previous = evaluated[index - 1]
      const gap = previous ? row.minute - previous.minute : 0
      const include = previous && !previous.reason && !row.reason && gap > 0 && gap <= maxGap
      let segment = '作为起点。'
      if (include) {
        const averageSeconds = gap * 30
        const liters = averageSeconds * (previous.flow + row.flow)
        volume += liters
        lowVolume += averageSeconds * (previous.low + row.low)
        highVolume += averageSeconds * (previous.high + row.high)
        sections += 1
        segment = `此段 ${format(liters)} L。`
      } else if (previous) {
        omitted += 1
        if (previous.fix.blocked || row.fix.blocked) {
          paused += 1
          segment = '端点换尺依据缺失，此段暂停，补齐依据后重算。'
        } else {
          segment = gap > maxGap ? `间隔超出 ${maxGap} 分钟，此段跳过。` : '端点有待复测读数，此段跳过。'
        }
      }
      const clause = row.fix.links.length
        ? row.fix.blocked
          ? `尺读 ${trim(row.rawStage)} mm 因换尺依据缺失未校正。`
          : `尺读 ${trim(row.rawStage)} mm 按${active}接回首尺扣 ${trim(row.fix.offset)} mm，校正为 ${trim(row.stage)} mm。`
        : ''
      return {
        id: row.item.id,
        title: row.item.name,
        value: row.reason ? '须复核' : `${format(row.flow)} L/s`,
        detail: `${row.minute} 分钟 · ${clause}水头 ${format(row.head)} mm。 ${row.reason || `瞬时范围 ${format(row.low)}–${format(row.high)} L/s。`} ${segment}`,
        tone: row.reason || previous && !include ? 'warn' as const : 'good' as const,
      }
    })
    return { evaluated, findings, volume, lowVolume, highVolume, sections, omitted, paused }
  }

  const chain = correcting ? buildChain(gauges, datum) : []
  const main = compute(chain, datum)
  const otherDatum: DatumBasis = datum === '安装簿差值' ? '同水面比对' : '安装簿差值'
  const alternative = correcting ? compute(buildChain(gauges, otherDatum), otherDatum) : undefined

  const gaugeFindings = chain.map((link, index) => {
    const observed = gaugeOffset(link.change, '同水面比对')
    const parts = [
      `安装簿差值 ${link.change.logOffset === '' ? '未登记' : trim(Number(link.change.logOffset)) + ' mm'}`,
      `同水面比对 ${observed === undefined ? '未登记' : trim(observed) + ' mm'}`,
    ]
    if (link.change.logOffset !== '' && observed !== undefined) {
      parts.push(`两种算法相差 ${trim(Math.abs(Number(link.change.logOffset) - observed))} mm`)
    }
    if (index > 0) {
      parts.push(link.cumulative === undefined ? '接龙至此中断，无法接回首尺' : `接回首尺累计扣 ${trim(link.cumulative)} mm`)
    }
    if (link.offset === undefined) parts.push(`${datum}未登记，其后区段暂停演算，补齐依据后重算`)
    return {
      id: 'gauge-' + link.change.id,
      title: `第 ${link.minute} 分钟换尺`,
      value: link.offset === undefined ? '依据缺失' : `扣 ${trim(link.offset)} mm`,
      detail: parts.join('，') + '。',
      tone: link.offset === undefined ? 'warn' as const : 'neutral' as const,
    }
  })

  const missing = chain.filter(link => link.offset === undefined).map(link => link.minute)
  const metrics = [
    { label: '累计体积范围', value: `${format(main.lowVolume)}–${format(main.highVolume)} L`, detail: `按水头 ±${error} mm 在每点传播` },
    { label: '有效积分', value: `${main.sections} 段`, detail: '只连接前后相邻的有效读数' },
    { label: '峰值流量', value: `${format(Math.max(0, ...main.evaluated.filter(row => !row.reason).map(row => row.flow)))} L/s`, detail: '仅比较处于率定范围内的读数' },
  ]
  if (alternative) {
    metrics.push({
      label: `另一种算法（${otherDatum}）`,
      value: `${signed(alternative.volume - main.volume)} L`,
      detail: `若改用${otherDatum}累计 ${format(alternative.volume)} L，当前按${datum}为 ${format(main.volume)} L。${alternative.paused ? `该依据有 ${alternative.paused} 段因缺依据暂停。` : ''}`,
    })
  }

  return {
    headline: !items.length ? '请先登记水面读数' : main.sections ? `累计过水 ${format(main.volume)} L` : main.paused ? '换尺依据缺失，相关区段暂停演算' : '没有可累计的有效读尺区段',
    summary: `按 ${exponent === 1.5 ? '矩形堰' : '三角堰'}率定公式累计 ${main.sections} 段，跳过 ${main.omitted} 段。最高水头阈值应用于含读尺误差的上缘。${correcting ? `已按${datum}校正 ${chain.length} 次换尺。` : ''}${missing.length ? `第 ${missing.join('、')} 分钟换尺依据缺失，相关区段暂停累计，补齐依据后重算。` : ''}`,
    metrics,
    findings: [...main.findings, ...gaugeFindings],
    plot: {
      title: '各时点流量与误差上界',
      unit: 'L/s',
      variant: 'range',
      marks: main.evaluated.filter(row => !row.reason).map(row => ({ label: `${row.minute} 分`, value: Number(row.flow.toFixed(2)), limit: Number(row.high.toFixed(2)), group: row.item.name })),
    },
  }
}
