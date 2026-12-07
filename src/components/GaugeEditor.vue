<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { gaugeFields } from '../domain/gauges'
import type { GaugeChange, InputValue } from '../core/types'
import FieldInput from './FieldInput.vue'

const props = defineProps<{ source: GaugeChange; onSave: (gauge: GaugeChange) => string; onRemove: (id: string) => string }>()
const emit = defineEmits<{ close: [] }>()
const values = ref<Record<string, InputValue>>({
  minute: props.source.minute,
  logOffset: props.source.logOffset,
  oldReading: props.source.oldReading,
  newReading: props.source.newReading,
})
const note = ref(props.source.note)
const confirm = ref(false)
const error = ref('')
const dialog = ref<HTMLElement>()
let previous: HTMLElement | null
onMounted(() => {
  previous = document.activeElement as HTMLElement | null
  dialog.value?.querySelector('input')?.focus()
})
onBeforeUnmount(() => { previous?.focus() })
function finish(message: string) {
  if (message) error.value = message
  else emit('close')
}
function save() {
  finish(props.onSave({
    id: props.source.id,
    minute: values.value.minute === '' ? '' : Number(values.value.minute),
    logOffset: values.value.logOffset === '' ? '' : Number(values.value.logOffset),
    oldReading: values.value.oldReading === '' ? '' : Number(values.value.oldReading),
    newReading: values.value.newReading === '' ? '' : Number(values.value.newReading),
    note: note.value,
  }))
}
</script>

<template>
  <div class="edit-layer" @keydown.esc="$emit('close')">
    <section ref="dialog" class="edit-sheet" role="dialog" aria-modal="true" aria-labelledby="gauge-editor-heading">
      <div class="editor-title"><h2 id="gauge-editor-heading">{{ source.id ? '编辑换尺登记' : '新增换尺登记' }}</h2><AppButton @click="$emit('close')">关闭</AppButton></div>
      <form class="form-grid" novalidate @submit.prevent="save">
        <div class="form-grid compact"><FieldInput v-for="field in gaugeFields" :key="field.key" :field="field"
          :value="values[field.key] ?? ''" @change="values[field.key] = $event" /></div>
        <label class="field"><span>备注</span><textarea v-model="note" rows="2" /></label>
        <small>换尺时刻当次读数仍记旧尺，其后读数按新尺换算；同一时刻重复登记会覆盖原记录，差值不会重复扣减。</small>
        <p v-if="error" class="feedback" role="alert">{{ error }}</p>
        <div class="actions action-row"><AppButton primary type="submit">保存登记</AppButton>
          <AppButton v-if="source.id" @click="confirm ? finish(onRemove(source.id)) : (confirm = true)">{{ confirm ? '确认删除' : '删除登记' }}</AppButton>
        </div>
      </form>
    </section>
  </div>
</template>
