<script setup lang="ts">
import { ref } from 'vue'
import { isFileDrag, useImportExport } from '@/composables/useImportExport'

const { importJson, importing, importKeys, loadImportFile } = useImportExport()
const fileInput = ref<HTMLInputElement | null>(null)
const draggingFile = ref(false)

// Without this, dropping a file on the page makes the browser navigate away to it
function onFileDragOver(event: DragEvent) {
  if (!isFileDrag(event.dataTransfer)) return
  event.preventDefault()
  event.dataTransfer!.dropEffect = 'copy'
  draggingFile.value = true
}

function onFileDragLeave(event: DragEvent) {
  const card = event.currentTarget as HTMLElement
  if (!card.contains(event.relatedTarget as Node | null)) draggingFile.value = false
}

async function onFileDrop(event: DragEvent) {
  if (!isFileDrag(event.dataTransfer)) return
  event.preventDefault()
  draggingFile.value = false
  if (importing.value) return
  await loadImportFile(event.dataTransfer!.files[0])
}

async function onFileChosen(event: Event) {
  const input = event.target as HTMLInputElement
  await loadImportFile(input.files?.[0])
  // Clear it so choosing the same file again still fires change
  input.value = ''
}
</script>

<template>
  <div class="import-tab-container">
    <!-- JSON Import -->
    <div class="import-section json-section">
      <div class="section-header">
        <h3 class="section-title">Import JSON</h3>
        <p class="tab-desc">Paste a JSON array of shortcut objects, or load or drop a backup file exported from Shortkeys.</p>
      </div>
      
      <div
        class="json-import-card"
        :class="{ 'is-drop-target': draggingFile }"
        @dragenter="onFileDragOver"
        @dragover="onFileDragOver"
        @dragleave="onFileDragLeave"
        @drop="onFileDrop"
      >
        <textarea class="field-textarea mono json-textarea" v-model="importJson" rows="8" placeholder='[
  {
    "key": "ctrl+shift+y",
    "action": "javascript",
    "label": "Extract page title",
    "code": "alert(document.title);"
  }
]'></textarea>
        <div class="action-bar json-action-bar">
          <span class="json-hint"><i class="mdi mdi-code-json"></i> Valid JSON required</span>
          <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="onFileChosen" />
          <div class="export-actions">
            <button class="btn btn-secondary" :disabled="importing" @click="fileInput?.click()">
              <i class="mdi mdi-file-upload-outline"></i> Load file
            </button>
            <button class="btn btn-primary" :disabled="importing" @click="importKeys">
              <i class="mdi mdi-import"></i> Import JSON
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
