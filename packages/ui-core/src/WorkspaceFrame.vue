<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'
import { Aperture, Folders, LayoutDashboard, Settings2, Radio, X } from 'lucide-vue-next'
import type { WorkspaceControls } from './WorkspaceLayout.js'
defineProps<{ model: WorkspaceControls | null }>()
const emit = defineEmits<{ ready: [regions: { content: HTMLElement; device: HTMLElement }] }>()
const content = useTemplateRef('content')
const device = useTemplateRef('device')
const dialog = useTemplateRef('dialog')
onMounted(() => emit('ready', { content: content.value!, device: device.value! }))
</script>
<template>
  <div class="facet-studio">
    <header class="studio-bar" v-if="model">
      <button class="studio-brand" @click="model.home" aria-label="Lens Facet"><Aperture :size="29" />Lens <b>Facet</b></button>
      <nav class="studio-nav" :aria-label="model.t.workbenchLabel">
        <button :aria-current="['new','compose','task'].includes(model.view) ? 'page' : undefined" @click="model.home"><LayoutDashboard />{{ model.t.workbenchLabel }}</button>
        <button :aria-current="model.view === 'projects' ? 'page' : undefined" @click="model.projects"><Folders />{{ model.t.projects }}</button>
        <button :aria-current="!['new','compose','task','projects'].includes(model.view) ? 'page' : undefined" @click="model.settings"><Settings2 />{{ model.t.controlCenter }}</button>
      </nav>
      <button class="device-status" :data-online="model.connected" :aria-label="model.phase" @click="dialog?.showModal()"><Radio :size="17" /><span>{{ model.phase }}</span></button>
    </header>
    <div class="studio-body" ref="content"></div>
    <dialog class="device-dialog" ref="dialog" :aria-label="model?.t.connectionLabel">
      <header><h2>{{ model?.t.connectionLabel }}</h2><form method="dialog"><button class="studio-icon" :aria-label="model?.t.closeNavigation"><X /></button></form></header>
      <div ref="device"></div>
    </dialog>
  </div>
</template>
