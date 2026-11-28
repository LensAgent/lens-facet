<script setup lang="ts">
import { ref, useTemplateRef } from 'vue'
import { Aperture, ArrowUp, FileText, Plus, ShieldCheck } from 'lucide-vue-next'
import type { Messages } from './messages.js'
import type { SlashCommandState } from './slash-command.js'
import { shouldSubmitOnEnter, type EnterBehavior } from './local-preferences.js'

const p = defineProps<{
  t: Messages; text: string; placeholder: string; locked: boolean; pending: boolean; disabled: boolean
  slash: SlashCommandState; enterBehavior: EnterBehavior
  models: string[]; model: string | null; efforts: readonly string[]; effort: string | null
  policies: string[]; policy: string | null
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
  <div class="session-landing__hero">
    <span class="ink-landing-symbol" aria-hidden="true"><Aperture :size="30" /></span>
    <h1>{{ t.newTask }}</h1>
  </div>
  <div class="composer-wrap">
    <div v-if="slash.isOpen" class="slash-menu" role="listbox" :aria-label="slash.stageLabel ?? t.insertCommand">
      <div v-if="slash.stageLabel" class="slash-menu__stage">{{ slash.stageLabel }}</div>
      <div v-if="!slash.items.length" class="slash-menu__empty">{{ t.noMatches }}</div>
      <button v-for="(item, i) in slash.items" :key="item.id" type="button" role="option"
        :aria-selected="i === slash.activeIndex" class="slash-menu__item" :class="{ 'is-active': i === slash.activeIndex }"
        @mouseenter="slash.setActiveIndex(i)" @click="slash.select(i); prompt?.focus()">
        <strong>{{ item.label }}</strong><span v-if="item.description">{{ item.description }}</span>
      </button>
    </div>
    <div class="composer ink-composer" :aria-busy="pending">
      <textarea ref="prompt" rows="3" :value="text" :aria-label="t.newTask" :placeholder="placeholder" :disabled="locked"
        @input="setText(($event.target as HTMLTextAreaElement).value)" @keydown="keydown"></textarea>
      <div class="ink-tools">
        <button class="ink-icon" :title="t.insertCommand" :aria-label="t.insertCommand" :disabled="locked" @click="insertCommand"><Plus /></button>
        <button class="ink-icon" :title="t.initialInstructions" :aria-label="t.initialInstructions" :aria-expanded="showInstructions"
          :disabled="locked" @click="showInstructions = !showInstructions"><FileText /></button>
        <label class="ink-pick"><ShieldCheck :size="15" />
          <select :value="policy ?? ''" :aria-label="t.policyPreset" :disabled="!policies.length" @change="setPolicy(($event.target as HTMLSelectElement).value)">
            <option v-if="!policies.length" value="">{{ t.noPolicyPreset }}</option>
            <option v-for="name in policies" :key="name">{{ name }}</option>
          </select>
        </label>
        <select :value="model ?? ''" :aria-label="t.model" @change="setModel(($event.target as HTMLSelectElement).value || null)">
          <option value="">{{ t.projectDefaultModel }}</option>
          <option v-for="name in models" :key="name">{{ name }}</option>
          <option v-if="model && !models.includes(model)" :value="model">{{ model }}</option>
        </select>
        <select v-if="efforts.length" :value="effort ?? ''" :aria-label="t.reasoningEffort" @change="setEffort(($event.target as HTMLSelectElement).value)">
          <option v-if="!effort" value="" disabled>{{ t.reasoningEffort }}</option>
          <option v-for="name in efforts" :key="name">{{ name }}</option>
        </select>
        <button class="ink-send" :aria-label="t.startTask" :title="t.startTask" :disabled="disabled" @click="submit"><ArrowUp :size="20" /></button>
      </div>
      <div v-if="showInstructions" class="ink-instructions">
        <label>{{ t.initialInstructions }}
          <textarea rows="3" :disabled="locked || suppress" :value="instructions" @input="setInstructions(($event.target as HTMLTextAreaElement).value)"></textarea>
        </label>
        <label v-if="canSuppress"><input type="checkbox" :checked="suppress" :disabled="locked" @change="setSuppress(($event.target as HTMLInputElement).checked)" /> {{ t.suppressInitialDefault }}</label>
        <details><summary>{{ t.preview }}</summary><pre>{{ preview }}</pre></details>
        <button type="button" :disabled="locked || (!suppress && !instructions)" @click="setInstructions(''); setSuppress(false)">{{ t.useDefault }}</button>
      </div>
    </div>
  </div>
</template>
