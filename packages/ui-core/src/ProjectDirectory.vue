<script setup lang="ts">
import { computed } from 'vue'
import { ArrowUpRight, Folder, Plus, Search, Settings2 } from 'lucide-vue-next'
import type { ProjectSummary } from '@lens/contracts-types'
import type { Messages } from './messages.js'
import type { ArchiveMode } from './project-list.js'
const p = defineProps<{ t: Messages; items: readonly ProjectSummary[]; locale: string; search: string; archive: ArchiveMode
  managing: boolean; connected: boolean; loading: boolean; failed: boolean; retry: () => void
  create: () => void; open: (id: string) => void; manage: () => void; setSearch: (s: string) => void; setArchive: (v: ArchiveMode) => void }>()
const visible = computed(() => p.items.filter(item => item.name.toLocaleLowerCase().includes(p.search.trim().toLocaleLowerCase())))
const date = computed(() => new Intl.DateTimeFormat(p.locale, { dateStyle: 'medium' }))
</script>
<template>
  <header class="page-heading"><h1>{{ t.projects }}</h1><button class="submit-brief" :disabled="!connected" @click="create"><Plus :size="16" />{{ t.newProject }}</button></header>
  <div class="library-tools">
    <label><Search :size="16" /><input type="search" :aria-label="t.searchProjects" :placeholder="t.searchProjects" :value="search" @input="setSearch(($event.target as HTMLInputElement).value)" /></label>
    <select :value="archive" :aria-label="t.projectListOptions" @change="setArchive(($event.target as HTMLSelectElement).value as ArchiveMode)">
      <option value="active">{{ t.activeProjects }}</option><option value="all">{{ t.activeAndArchived }}</option><option value="archived">{{ t.archivedOnly }}</option>
    </select>
    <button class="text-action" :aria-pressed="managing" @click="manage"><Settings2 :size="16" />{{ t.manageProjects }}</button>
  </div>
  <template v-if="!managing">
    <p v-if="failed" role="alert">{{ t.loadWorkError }} <button @click="retry">{{ t.retry }}</button></p>
    <p v-else-if="loading">{{ t.loading }}</p>
    <p v-else-if="!visible.length">{{ search || archive !== 'active' ? t.noMatches : t.firstProjectHint }}</p>
    <div v-else class="directory-grid">
      <button v-for="project in visible" :key="project.project_id" class="directory-project" @click="project.archived_at ? manage() : open(project.project_id)">
        <span><Folder /><ArrowUpRight :size="17" /></span><strong>{{ project.name }}</strong>
        <small>{{ t.updated }} · {{ date.format(new Date(project.updated_at)) }}</small>
      </button>
    </div>
  </template>
</template>
