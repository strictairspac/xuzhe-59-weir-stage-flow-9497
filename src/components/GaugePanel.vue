<script setup lang="ts">
import { computed, ref } from 'vue'
import { blankGauge, describeGauge } from '../domain/gauges'
import type { GaugeChange } from '../core/types'
import { useWorkspace, workspace } from '../store'
import GaugeEditor from './GaugeEditor.vue'

const app = useWorkspace()
const edited = ref<GaugeChange>()
const editable = computed(() => app.state.role === 'operator')
const sorted = computed(() => [...app.state.gauges].sort((a, b) => Number(a.minute) - Number(b.minute)))
</script>

<template>
  <section class="panel">
    <div class="actions"><h2>换尺登记</h2><AppButton v-if="editable" primary @click="edited = blankGauge()">新增换尺</AppButton></div>
    <p>换尺时刻当次读数仍记旧尺，其后读数按新尺换算；晚到的读尺记录按采样时刻的用尺自动换算。同一时刻重复登记会覆盖原记录，差值不会重复扣减。</p>
    <div v-if="!sorted.length" class="empty">尚未登记换尺。发生换尺时，请登记换尺时刻、安装簿差值或同水面比测读数。</div>
    <ul v-else class="gauge-list">
      <li v-for="gauge in sorted" :key="gauge.id">
        <span>{{ describeGauge(gauge) }}<small v-if="gauge.note">{{ gauge.note }}</small></span>
        <AppButton v-if="editable" class="small-button" :aria-label="'编辑第 ' + gauge.minute + ' 分钟换尺'" @click="edited = { ...gauge }">编辑</AppButton>
      </li>
    </ul>
    <GaugeEditor v-if="edited && editable" :source="edited" :on-save="workspace.saveGauge" :on-remove="workspace.removeGauge" @close="edited = undefined" />
  </section>
</template>
