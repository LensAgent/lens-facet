<script setup lang="ts">
import { SendHorizontal, X } from 'lucide-vue-next'
import type { Messages } from './messages.js'
import type { SlashCommandState } from './slash-command.js'
import { shouldSubmitOnEnter, type EnterBehavior } from './local-preferences.js'
const p = defineProps<{
  t: Messages; text: string; synced: boolean; pending: boolean; disabled: boolean; side: boolean; asking: boolean
  model: string | null; models: string[]; effort: string | null; efforts: readonly string[]; modelLocked: boolean
  enterBehavior: EnterBehavior; slash: SlashCommandState; write: (value: string) => void; send: () => void
  selectModel: (value: string) => void; selectEffort: (value: string) => void; exitSide: () => void
}>()
function keydown(e: KeyboardEvent) {
  if (p.slash.onKeyDown(e)) return
  if (shouldSubmitOnEnter(e, p.enterBehavior)) { e.preventDefault(); if (!p.disabled) p.send() }
}
</script>
<template>
  <div class="reply-box">
    <div class="reply-entry">
      <textarea rows="2" :value="text" :aria-label="side ? t.sideQuestionLabel : t.messageLens" :disabled="!synced || pending"
        :placeholder="!synced ? t.waitingConnection : side ? t.sideQuestionLabel : t.messageLens" @keydown="keydown"
        @input="write(($event.target as HTMLTextAreaElement).value)" />
      <button class="submit-brief" :aria-label="asking ? t.sideQuestionLabel : t.sendMessage" :disabled="disabled" @click="send"><SendHorizontal :size="18" /></button>
    </div>
    <div class="reply-tools">
      <label>{{ t.model }}
        <select :value="model ?? ''" :disabled="modelLocked || !models.length" @change="selectModel(($event.target as HTMLSelectElement).value)">
          <option v-if="!model" value="" disabled>{{ t.projectDefault }}</option>
          <option v-if="model && !models.includes(model)" :value="model">{{ model }}</option>
          <option v-for="name in models" :key="name">{{ name }}</option>
        </select></label>
      <label v-if="efforts.length">{{ t.reasoningEffort }}
        <select :value="effort ?? ''" :disabled="modelLocked" @change="selectEffort(($event.target as HTMLSelectElement).value)">
          <option v-if="!effort" value="" disabled>{{ t.projectDefault }}</option><option v-for="name in efforts" :key="name">{{ name }}</option>
        </select></label>
      <button v-if="side" :disabled="pending" @click="exitSide">{{ t.sideQuestionLabel }} <X :size="13" /></button>
    </div>
  </div>
</template>
