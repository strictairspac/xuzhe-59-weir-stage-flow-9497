import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { asDatum, seedGauges, validateGauge } from '../domain/gauges'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import type { GaugeChange, Item, Parameters, Role, Snapshot, State } from './types'

export function createWorkspace() {
  let current: State = readState() ?? { items: structuredClone(seedRecords), gauges: structuredClone(seedGauges), runs: [], handoffs: [], role: 'operator' }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    saveGauge(source: GaugeChange) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const gauge: GaugeChange = {
        id: source.id,
        minute: source.minute === '' ? '' : Number(source.minute),
        logOffset: source.logOffset === '' ? '' : Number(source.logOffset),
        oldReading: source.oldReading === '' ? '' : Number(source.oldReading),
        newReading: source.newReading === '' ? '' : Number(source.newReading),
        note: source.note.trim(),
      }
      const error = validateGauge(gauge)
      if (error) return error
      if (gauge.id && current.gauges.some(existing => existing.id === gauge.id)) {
        return commit({ ...current, gauges: current.gauges.map(existing => existing.id === gauge.id ? gauge : existing) })
      }
      // 同一时刻只允许一条换尺登记：重试登记覆盖原记录，差值不会重复扣减。
      const duplicate = current.gauges.find(existing => existing.minute === gauge.minute)
      if (duplicate) {
        const merged = { ...gauge, id: duplicate.id }
        return commit({ ...current, gauges: current.gauges.map(existing => existing.id === duplicate.id ? merged : existing) })
      }
      return commit({ ...current, gauges: [...current.gauges, { ...gauge, id: crypto.randomUUID() }] })
    },
    removeGauge(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, gauges: current.gauges.filter(gauge => gauge.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const datum = asDatum(parameters.datum)
        const inputs = items.map(item => item.name + ' · ' + item.id)
        if (datum !== '不校正' && current.gauges.length) {
          inputs.push(`换尺校正依据：${datum}（已登记 ${current.gauges.length} 次换尺）`)
        }
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs,
          result: evaluate(items, parameters, current.gauges),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
  }
}

export const workspace = createWorkspace()
