<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowDownRight, ArrowRight, ChevronRight, FileText, FolderOpen, FolderPlus, Layers3, ListTodo, Plus, Search } from 'lucide-vue-next'
import type { ProjectSummary, TaskSummary, WorkspaceSummary } from '@lens/contracts-types'
import type { Messages } from './messages.js'

const p = defineProps<{
  t: Messages; locale: string; project: ProjectSummary | null; tasks: readonly TaskSummary[]
  projects: readonly ProjectSummary[]; workspaces: readonly WorkspaceSummary[]; workspaceId: string | null
  connected: boolean; loading: boolean; failed: boolean; retry: () => void
  choose: (id: string) => void; create: () => void; compose: () => void
  openTask: (project: string, task: string) => void; files: (workspace?: string) => void
}>()
const search = ref('')
const date = computed(() => new Intl.DateTimeFormat(p.locale, { month: 'short', day: 'numeric' }))
const matches = computed(() => p.tasks.filter(task => task.title.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()))
  .slice().sort((a,b) => b.updated_at.localeCompare(a.updated_at)))
</script>
<template>
  <div class="desk-home">
    <header class="page-heading">
      <h1>{{ t.workbenchLabel }}</h1>
      <label v-if="projects.length > 1" class="project-switch"><Layers3 :size="16" />
        <select :value="project?.project_id" :aria-label="t.switchProject" @change="choose(($event.target as HTMLSelectElement).value)">
          <option v-for="item in projects" :key="item.project_id" :value="item.project_id">{{ item.name }}</option>
        </select>
      </label>
    </header>
    <article class="project-cover">
      <div class="cover-art" aria-hidden="true"><i v-for="i in 6" :key="i"></i></div>
      <div class="cover-copy">
        <FolderOpen v-if="project" :size="26" /><FolderPlus v-else :size="26" />
        <h2>{{ project?.name ?? (failed ? t.loadWorkError : loading || !connected ? t.waitingConnection : t.firstProject) }}</h2>
        <p v-if="!project && connected && !loading && !failed">{{ t.firstProjectHint }}</p>
        <button v-if="failed && !project" class="cover-action" @click="retry">{{ t.retry }}</button>
        <button v-else class="cover-action" :disabled="!connected || (!project && loading)" @click="project ? compose() : create()"><Plus :size="17" />{{ project ? t.newTask : t.newProject }}</button>
      </div>
    </article>
    <div v-if="project" class="desk-columns">
      <section class="work-list">
        <header><h2>{{ t.recentWork }}</h2><label v-if="tasks.length" class="task-find"><Search :size="16" />
          <input type="search" :placeholder="t.findTask" :aria-label="t.findTask" v-model="search" /></label></header>
        <p v-if="failed" role="alert">{{ t.loadWorkError }} <button class="text-action" @click="retry">{{ t.retry }}</button></p>
        <p v-else-if="loading">{{ t.loading }}</p>
        <ol v-else-if="matches.length" class="task-ledger">
          <li v-for="task in matches" :key="task.task_id">
            <button @click="openTask(task.project_id, task.task_id)">
              <span class="ledger-icon"><FileText :size="18" /></span><strong>{{ task.title }}</strong>
              <time :datetime="task.updated_at">{{ date.format(new Date(task.updated_at)) }}</time><ChevronRight :size="15" />
            </button>
          </li>
        </ol>
        <p v-else-if="search">{{ t.noMatches }}</p>
        <div v-else class="home-empty"><ListTodo :size="24" /><p>{{ t.noTasksYet }}</p></div>
      </section>
      <section class="work-files">
        <header><h2>{{ t.files }}</h2><ArrowDownRight :size="18" /></header>
        <button v-for="ws in workspaces" :key="ws.workspace_id" class="file-row" @click="files(ws.workspace_id)">
          <FolderOpen :size="19" /><span>{{ ws.name }}</span><ArrowRight :size="16" /></button>
        <button v-if="!workspaces.length" class="text-action" @click="files()">{{ t.files }} <ArrowRight :size="16" /></button>
      </section>
    </div>
  </div>
</template>
