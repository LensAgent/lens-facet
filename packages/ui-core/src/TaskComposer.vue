<script setup lang="ts">
import { ref, useTemplateRef } from 'vue'
import { ArrowRight, ChevronDown, FileText, Slash } from 'lucide-vue-next'
import type { Messages } from './messages.js'
import type { SlashCommandState } from './slash-command.js'
import { shouldSubmitOnEnter, type EnterBehavior } from './local-preferences.js'

const p = defineProps<{
  t: Messages; text: string; placeholder: string; locked: boolean; pending: boolean; disabled: boolean
  missingCredential: string; configure: () => void
  slash: SlashCommandState; enterBehavior: EnterBehavior
  models: string[]; model: string | null; efforts: readonly string[]; effort: string | null
  policies: string[]; policy: string | null; terminalStatus: string
  instructions: string; canSuppress: boolean; suppress: boolean; preview: string
  setText: (s: string) => void; setInstructions: (s: string) => void; setSuppress: (b: boolean) => void
  setModel: (s: string | null) => void; setEffort: (s: string) => void; setPolicy: (s: string) => void
  submit: () => void
}>()
const showInstructions = ref(false)
const prompt = useTemplateRef('prompt')
function keydown(event: KeyboardEvent) {
  if (p.slash.onKeyDown(event)) return
  if (shouldSubmitOnEnter(event, p.enterBehavior)) { event.preventDefault(); p.submit() }
}
function insertCommand() {
  p.setText(p.text.length === 0 || p.text.endsWith(' ') ? p.text + '/' : p.text + ' /')
  prompt.value?.focus()
}
</script>

<template>
  <header class="brief-heading"><h1>{{ t.newTask }}</h1></header>
  <div class="brief-layout">
    <section class="brief-editor">
      <label for="facet-task-brief">{{ t.taskBrief }}</label>
      <textarea id="facet-task-brief" ref="prompt" rows="8" :value="text" :placeholder="placeholder" :disabled="locked"
        @input="setText(($event.target as HTMLTextAreaElement).value)" @keydown="keydown"></textarea>
    <div v-if="slash.isOpen" class="slash-menu" role="listbox" :aria-label="slash.stageLabel ?? t.insertCommand">
      <div v-if="slash.stageLabel" class="slash-menu__stage">{{ slash.stageLabel }}</div>
      <div v-if="!slash.items.length" class="slash-menu__empty">{{ t.noMatches }}</div>
      <button v-for="(item, i) in slash.items" :key="item.id" type="button" role="option"
        :aria-selected="i === slash.activeIndex" class="slash-menu__item" :class="{ 'is-active': i === slash.activeIndex }"
        @mouseenter="slash.setActiveIndex(i)" @click="slash.select(i); prompt?.focus()">
        <strong>{{ item.label }}</strong><span v-if="item.description">{{ item.description }}</span>
      </button>
    </div>
      <div v-if="missingCredential" class="run-error" role="status">
        <span>{{ missingCredential }}</span>
        <button type="button" class="text-action" @click="configure">{{ t.configureModel }}</button>
      </div>
      <div class="brief-actions">
        <button class="text-action" :disabled="locked" @click="insertCommand"><Slash :size="15" />{{ t.insertCommand }}</button>
        <button class="submit-brief" :disabled="disabled" :aria-busy="pending" @click="submit">{{ pending ? t.loading : t.startTask }}<ArrowRight :size="17" /></button>
      </div>
    </section>
    <aside class="brief-options">
      <h2>{{ t.taskOptions }}</h2>
      <label>{{ t.policyPreset }}
          <select :value="policy ?? ''" :aria-label="t.policyPreset" :disabled="!policies.length" @change="setPolicy(($event.target as HTMLSelectElement).value)">
            <option v-if="!policies.length" value="">{{ t.noPolicyPreset }}</option>
            <option v-for="name in policies" :key="name">{{ name }}</option>
          </select>
          <small v-if="terminalStatus" role="status">{{ terminalStatus }}</small>
        </label>
        <label>{{ t.model }}<select :value="model ?? ''" :aria-label="t.model" @change="setModel(($event.target as HTMLSelectElement).value || null)">
          <option value="">{{ t.projectDefaultModel }}</option>
          <option v-for="name in models" :key="name">{{ name }}</option>
          <option v-if="model && !models.includes(model)" :value="model">{{ model }}</option>
        </select>
        </label>
        <label v-if="efforts.length">{{ t.reasoningEffort }}<select :value="effort ?? ''" :aria-label="t.reasoningEffort" @change="setEffort(($event.target as HTMLSelectElement).value)">
          <option v-if="!effort" value="" disabled>{{ t.reasoningEffort }}</option>
          <option v-for="name in efforts" :key="name">{{ name }}</option>
        </select>
        </label>
      <button class="brief-disclosure" :disabled="locked" :aria-expanded="showInstructions" @click="showInstructions = !showInstructions">
        <FileText :size="16" />{{ t.initialInstructions }}<ChevronDown :size="15" />
      </button>
      <div v-if="showInstructions" class="ink-instructions">
        <label>{{ t.initialInstructions }}
          <textarea rows="3" :disabled="locked || suppress" :value="instructions" @input="setInstructions(($event.target as HTMLTextAreaElement).value)"></textarea>
        </label>
        <label v-if="canSuppress"><input type="checkbox" :checked="suppress" :disabled="locked" @change="setSuppress(($event.target as HTMLInputElement).checked)" /> {{ t.suppressInitialDefault }}</label>
        <details><summary>{{ t.preview }}</summary><pre>{{ preview }}</pre></details>
        <button type="button" :disabled="locked || (!suppress && !instructions)" @click="setInstructions(''); setSuppress(false)">{{ t.useDefault }}</button>
      </div>
    </aside>
  </div>
</template>
