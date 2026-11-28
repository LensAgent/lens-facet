<script setup lang="ts">
import { computed } from 'vue'
import { ArrowLeft, ChevronDown, SlidersHorizontal } from 'lucide-vue-next'
import type { Surface } from '@lens/domain'
type Destination = { id: Surface; title: string }
const p = defineProps<{
  view: Surface; title: string; backLabel: string; advancedLabel: string; expanded: boolean
  primary: Destination[]; groups: { title: string; items: Destination[] }[]
  back: () => void; toggle: () => void; navigate: (view: Surface) => void
}>()
const selected = computed(() => [...p.primary,...p.groups.flatMap(group => group.items)].find(item => item.id === p.view))
</script>
<template>
  <header class="control-heading">
    <button class="back-link" @click="back"><ArrowLeft :size="16" />{{ backLabel }}</button>
    <h1>{{ title }}</h1>
    <nav class="control-destinations" :aria-label="title">
      <button v-for="item in primary" :key="item.id" :aria-current="item.id === view ? 'page' : undefined" @click="navigate(item.id)">{{ item.title }}</button>
      <button :aria-expanded="expanded" @click="toggle"><SlidersHorizontal :size="15" />{{ advancedLabel }}<ChevronDown :size="14" /></button>
    </nav>
    <label v-if="expanded" class="advanced-picker">{{ advancedLabel }}
      <select :value="primary.some(item => item.id === view) ? '' : view" @change="navigate(($event.target as HTMLSelectElement).value as Surface)">
        <option value="" disabled>{{ advancedLabel }}</option>
        <optgroup v-for="group in groups" :key="group.title" :label="group.title">
          <option v-for="item in group.items" :value="item.id" :key="item.id">{{ item.title }}</option>
        </optgroup>
      </select>
    </label>
    <h2>{{ selected?.title }}</h2>
  </header>
</template>
