<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { Aperture, ChevronDown, FolderPlus, Menu, PanelLeftClose, Plus, Search, Settings2, SlidersHorizontal } from 'lucide-vue-next'
import type { ArchiveMode, WorkspaceControls } from './WorkspaceLayout.js'

const props = defineProps<{ model: WorkspaceControls }>()
const emit = defineEmits<{ ready: [regions: { tree: HTMLElement; footer: HTMLElement; content: HTMLElement }] }>()
const tree = useTemplateRef('tree')
const footer = useTemplateRef('footer')
const content = useTemplateRef('content')
const toggle = useTemplateRef('toggle')
const close = useTemplateRef('close')
const narrow = window.matchMedia('(max-width: 52rem)')
const mobile = ref(narrow.matches)
function resize() {
  mobile.value = narrow.matches
  if (!mobile.value && props.model.open) props.model.setOpen(false)
}
function keyboard(event: KeyboardEvent) {
  if (event.key === 'Escape' && mobile.value && props.model.open && !document.querySelector('[role="dialog"]')) {
    props.model.setOpen(false)
  }
}
watch(() => props.model.open, async open => {
  if (!mobile.value) return
  await nextTick()
  if (open) close.value?.focus()
  else toggle.value?.focus()
})
onMounted(() => {
  emit('ready', { tree: tree.value!, footer: footer.value!, content: content.value! })
  narrow.addEventListener('change', resize)
  window.addEventListener('keydown', keyboard)
})
onBeforeUnmount(() => {
  narrow.removeEventListener('change', resize)
  window.removeEventListener('keydown', keyboard)
})
</script>

<template>
  <div class="ink-workspace" :style="{ '--rail-width': model.sidebarWidth + 'px' }">
    <aside id="facet-projects" class="ink-rail" :class="{ 'is-open': model.open }" :inert="mobile && !model.open">
      <header class="ink-brand">
        <span class="ink-symbol"><Aperture :size="24" /></span><strong>Lens Facet</strong>
        <button v-if="mobile" ref="close" class="ink-icon" :aria-label="model.t.closeNavigation" @click="model.setOpen(false)"><PanelLeftClose /></button>
      </header>
      <button class="ink-new" @click="model.newTask"><Plus :size="18" />{{ model.t.newTask }}</button>
      <div class="ink-projects">
        <div class="ink-section"><h2>{{ model.t.projects }}</h2>
          <button class="ink-icon" :title="model.t.createProject" :aria-label="model.t.newProject" :disabled="!model.canCreate" @click="model.createProject"><FolderPlus /></button>
        </div>
        <label class="ink-search"><Search :size="15" />
          <input type="search" :value="model.search" :aria-label="model.t.searchProject" :placeholder="model.t.searchProjects"
            @input="model.setSearch(($event.target as HTMLInputElement).value)" @keydown.esc.stop="model.setSearch('')" />
        </label>
        <label class="ink-filter"><SlidersHorizontal :size="14" />
          <select :aria-label="model.t.projectListOptions" :value="model.archive" @change="model.setArchive(($event.target as HTMLSelectElement).value as ArchiveMode)">
            <option value="active">{{ model.t.activeProjects }}</option>
            <option value="all">{{ model.t.activeAndArchived }}</option>
            <option value="archived">{{ model.t.archivedOnly }}</option>
          </select><ChevronDown :size="14" />
        </label>
      </div>
      <div ref="tree" class="ink-tree"></div>
      <div ref="footer" class="ink-footer"></div>
    </aside>
    <button v-if="mobile && model.open" class="ink-scrim" tabindex="-1" :aria-label="model.t.closeNavigation" @click="model.setOpen(false)"></button>
    <section class="ink-desk" :inert="mobile && model.open">
      <header class="ink-toolbar">
        <button v-if="mobile" ref="toggle" class="ink-icon" aria-controls="facet-projects" :aria-expanded="model.open" :aria-label="model.t.openNavigation" @click="model.setOpen(true)"><Menu /></button>
        <span v-if="model.projectName" class="ink-crumb">{{ model.projectName }} / </span><strong>{{ model.page }}</strong>
        <button class="ink-icon" :aria-label="model.t.controlCenter" :title="model.t.controlCenter" @click="model.showSettings"><Settings2 /></button>
      </header>
      <div ref="content" class="ink-content"></div>
    </section>
  </div>
</template>
