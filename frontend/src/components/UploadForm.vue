<template>
  <div>
    <form
      class="upload-form"
      @submit.prevent="handleUpload"
      @dragover.prevent="setDragActive(true)"
      @dragleave.prevent="setDragActive(false)"
      @drop.prevent.stop="onDrop"
      @mousedown.stop
      @mouseup.stop
      @click.stop
      @dblclick.stop
      @selectstart.stop
    >
      <label
        for="track-upload"
        class="upload-label drop-area"
        :class="{ 'drag-active': dragActive }"
      >
        <span v-if="!selectedFile">Choose a GPX or KML file, or drop it here</span>
        <span v-else>File: {{ selectedFile.name }}</span>
        <input
          id="track-upload"
          type="file"
          accept=".gpx,.kml"
          class="upload-input"
          aria-label="Choose GPX or KML track"
          :disabled="uploading"
          @change="onFileChange"
        >
      </label>
      <template v-if="selectedFile && !trackExists">
        <label for="track-name-input">Track name</label>
        <input
          id="track-name-input"
          v-model="trackName"
          class="track-name-input ui-field"
          type="text"
          :disabled="uploading"
          placeholder="Track name"
          autocomplete="off"
          @mousedown.stop
          @mouseup.stop
          @click.stop
          @dblclick.stop
          @selectstart.stop
          @dragstart.prevent
        >
        <details class="upload-categories" open>
          <summary>
            <span>{{ categoryValues.length ? `Categories (${categoryValues.length})` : 'Categories (required)' }}</span>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6" /></svg>
          </summary>
          <div class="upload-categories-content">
            <TrackCategoryPicker v-model="categoryValues" :disabled="uploading" class="track-category-select" required />
          </div>
        </details>
      </template>
      <transition name="fade-slide">
        <div
          v-if="trackExists"
          class="upload-warning upload-warning-centered" role="status"
        >
          <span>Track already exists</span>
          <button
            v-if="existingTrackId"
            type="button" class="track-link-btn ui-secondary"
            v-tooltip="'View existing track'"
            aria-label="View existing track"
            @click="navigateToExistingTrack"
          >
            Show track
          </button>
        </div>
      </transition>
      <transition name="fade-slide">
        <div
          v-if="!trackExists && warning" role="alert"
          :class="['upload-warning', { 'upload-warning-centered': warning && warning.includes('exists') }]"
        >
          {{ warning }}
        </div>
      </transition>
      <ErrorNotice v-if="uploadError" ref="errorNotice" class="upload-error" @focusin="handleErrorFocus" title="Track was not uploaded" :error="uploadError" />

      <transition name="fade-slide">
        <div
          v-if="uploadSuccess"
          role="status"
          class="upload-success upload-success-harmonized"
        >
          <span class="success-text">Track uploaded successfully!</span>
          <div
            v-if="uploadedTrackData"
            class="success-actions"
          >
            <button
              type="button" class="track-link-btn ui-secondary"
              v-tooltip="'View uploaded track'"
              aria-label="View track"
              @click="navigateToTrack"
            >
              Show track
            </button>
            <button
              type="button" class="copy-link-btn ui-control"
              :disabled="copyingLink"
              v-tooltip="copyingLink ? 'Copying...' : linkCopied ? 'Link copied!' : 'Copy track link'"
              aria-label="Copy track link"
              @click="copyTrackUrl"
            >
              <svg
                v-if="!copyingLink && !linkCopied"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.53 1.53" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.53-1.53" />
              </svg>
              <svg
                v-else-if="linkCopied"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <polyline points="20,6 9,17 4,12" />
              </svg>
              <svg
                v-else
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <circle
                  cx="12"
                  cy="12"
                  r="3"
                />
                <path d="M12 1v6M12 17v6M4.22 4.22l4.24 4.24M15.54 15.54l4.24 4.24M1 12h6M17 12h6M4.22 19.78l4.24-4.24M15.54 8.46l4.24-4.24" />
              </svg>
            </button>
          </div>
        </div>
      </transition>
      <div v-if="selectedFile" class="upload-actions" :class="{ 'upload-recovery-actions': uploadError }">
        <p v-if="!trackExists" class="m-0 text-sm leading-snug text-muted">Anyone can see this track on the map.</p>
        <TrackActionButton action="upload" :loading="uploading"
          type="submit"
          class="upload-btn ui-primary"
          :disabled="uploading || !selectedFile || !trackName.trim() || trackExists || checkingExists || !categoryValues.length"
        >
          {{ uploading ? 'Uploading…' : uploadError ? 'Retry upload' : 'Upload track' }}
        </TrackActionButton>
      </div>
      <p v-if="uploading" role="status">Uploading your file. Keep this window open.</p>
    </form>
  </div>
</template>
<script setup>
import TrackActionButton from "./TrackActionButton.vue";
import { TRACK_CATEGORIES, validateCategories } from "../domain/trackCategories";
import { ref, shallowRef, nextTick, watch, computed } from 'vue';
import { useRouter } from 'vue-router';
import TrackCategoryPicker from './TrackCategoryPicker.vue';
import ErrorNotice from './ErrorNotice.vue';
import { toApiError } from '../errors/apiError';
import { useTracks } from '../composables/useTracks';
const { uploadTrack, checkTrackDuplicate } = useTracks();
const router = useRouter();
const emit = defineEmits(['upload', 'uploaded', 'update:dragActive']);
const props = defineProps({ dragActive: Boolean });
const selectedFile = ref(null);
const dragActive = ref(props.dragActive);
const trackName = ref("");
const trackCategories = ref([]); // Array of objects: { value, label }
const trackExists = ref(false);
const existingTrackId = ref(null); // Store existing track ID for duplicate case
const checkingExists = ref(false);
const warning = ref("");
const uploadError = shallowRef(null);
const errorNotice = ref(null);
const uploadSuccess = ref(false);
const uploading = ref(false);
const uploadedTrackData = ref(null); // Store uploaded track data (id, url)
const copyingLink = ref(false);
const linkCopied = ref(false);
const categoriesList = TRACK_CATEGORIES;
const categoryValues = computed({get: () => trackCategories.value.map(option => option.value), set: values => { trackCategories.value = values.map(value => ({value, label: categoriesList.find(option => option.value === value)?.label ?? value})); }});
watch(() => props.dragActive, v => dragActive.value = v);
watch(selectedFile, async (file) => {
  warning.value = "";
  uploadError.value = null;
  trackExists.value = false;
  existingTrackId.value = null;
  // Do not reset uploadSuccess here, so the message stays visible after upload
  if (file) {
    checkingExists.value = true;
    try {
    const { alreadyExists, id, warning: warnMsg } = await checkTrackDuplicate({
      file
    });
    if (selectedFile.value !== file) return;
    trackExists.value = alreadyExists;
    existingTrackId.value = id || null;
    warning.value = warnMsg || "";
    } catch {
      if (selectedFile.value === file) warning.value = 'Could not check for duplicates. Please retry.';
    } finally {
      if (selectedFile.value === file) checkingExists.value = false;
    }
  } else checkingExists.value = false;
});
function setDragActive(val) {
  dragActive.value = val;
  emit('update:dragActive', val);
}
function onFileChange(event) {
  if (uploading.value) return;
  const file = event.target.files[0];
  selectedFile.value = file || null;
  if (file) {
    trackName.value = file.name.replace(/\.[^.]+$/, "").normalize('NFC');
    uploadSuccess.value = false; // Hide success message on new file
    uploadedTrackData.value = null; // Clear uploaded track data
    copyingLink.value = false; // Reset copying state
    linkCopied.value = false; // Reset copied state
  } else {
    trackName.value = "";
  }
}
defineExpose({ handleDrop: onDrop });
function onDrop(event) {
  if (uploading.value) return;
  setDragActive(false);
  const file = event.dataTransfer.files[0];
  if (file) {
    selectedFile.value = file;
    // Populate trackName from original filename (without extension)
    try {
      trackName.value = file.name.replace(/\.[^.]+$/, "").normalize('NFC');
    } catch (e) {
      // If normalize is unavailable or fails, fallback to raw name without extension
      trackName.value = file.name.replace(/\.[^.]+$/, "");
    }

    uploadSuccess.value = false; // Hide success message on new file
    uploadedTrackData.value = null; // Clear uploaded track data
    copyingLink.value = false; // Reset copying state
    linkCopied.value = false; // Reset copied state
  }
}
async function handleErrorFocus(event) {
  const target = event.target;
  if (!target?.matches?.('summary')) return;
  await nextTick();
  if (target.isConnected && target === document.activeElement) target.scrollIntoView?.({ block: 'nearest' });
}

async function handleUpload() {
  if (uploading.value || !selectedFile.value || trackExists.value || checkingExists.value) return;
  if (!categoryValues.value.length) { warning.value = 'Select at least one category before uploading.'; return; }
  const categoryError = validateCategories(categoryValues.value);
  if (categoryError) { warning.value = categoryError; return; }
  warning.value = '';
  uploadError.value = null;
  uploading.value = true;
  try {
    const response = await uploadTrack({
      file: selectedFile.value,
      name: trackName.value.normalize('NFC'),
      categories: trackCategories.value.length
        ? trackCategories.value.map(obj => obj.value)
        : []
    });
    if (response.alreadyExists) {
      trackExists.value = true;
      existingTrackId.value = response.id;
      return;
    }

    // Store the upload response data
    uploadedTrackData.value = response;

    selectedFile.value = null;
    trackName.value = "";
    trackCategories.value = [];
    uploadSuccess.value = true;
    emit('uploaded');
  } catch (e) {
    uploadError.value = toApiError(e, {method:'POST',path:'/api/tracks/upload'});
    await nextTick();
    errorNotice.value?.$el.focus({ preventScroll: true });
    errorNotice.value?.$el.scrollIntoView?.({ block: 'start' });
  } finally {
    uploading.value = false;
  }
}

// Function to navigate to the uploaded track
function navigateToTrack() {
  if (uploadedTrackData.value && uploadedTrackData.value.id) {
    router.push(`/track/${uploadedTrackData.value.id}`);
  }
}

// Function to navigate to existing track (for duplicate case)
function navigateToExistingTrack() {
  if (existingTrackId.value) {
    router.push(`/track/${existingTrackId.value}`);
  }
}

// Function to copy track URL to clipboard
async function copyTrackUrl() {
  if (!uploadedTrackData.value) return;

  copyingLink.value = true;
  try {
    // Create the shareable URL
    const trackUrl = `${window.location.origin}/track/${uploadedTrackData.value.id}`;

    // Copy to clipboard
    await navigator.clipboard.writeText(trackUrl);

    // Show success feedback
    linkCopied.value = true;
    setTimeout(() => {
      linkCopied.value = false;
    }, 2000);
  } catch (error) {
    console.error('Failed to copy link:', error);
    // Fallback for older browsers
    try {
      const textArea = document.createElement('textarea');
      textArea.value = `${window.location.origin}/track/${uploadedTrackData.value.id}`;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);

      // Show success feedback for fallback too
      linkCopied.value = true;
      setTimeout(() => {
        linkCopied.value = false;
      }, 2000);
    } catch (fallbackError) {
      console.error('Fallback copy failed:', fallbackError);
    }
  } finally {
    copyingLink.value = false;
  }
}
</script>
<style scoped>
.upload-label {
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  cursor: pointer;
  border: 1px dashed var(--color-action);
  border-radius: var(--radius-control);
  font-size: var(--text-sm);
  line-height: var(--leading-snug);
  color: var(--color-ink);
}
.upload-label input[type="file"] { position: absolute; width: 1px; height: 1px; opacity: 0; clip-path: inset(50%); }
.upload-label:focus-within { outline: 2px solid var(--color-focus-ring); outline-offset: 2px; }
.upload-form .drop-area.drag-active { background: var(--color-canvas); border-style: solid; }
.upload-warning, .upload-success-harmonized {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 12px;
  border-radius: var(--radius-control);
  background: var(--color-canvas);
  color: var(--color-warning);
  font-weight: var(--weight-medium);
  line-height: var(--leading-snug);
}
.upload-success-harmonized { color: var(--color-success); }
.success-actions { display: flex; align-items: center; gap: 8px; }
.copy-link-btn { color: var(--color-action); }
.copy-link-btn svg { width: 18px; height: 18px; }
.fade-slide-enter-from, .fade-slide-leave-to { opacity: 0; }
@media (prefers-reduced-motion: no-preference) {
  .fade-slide-enter-active, .fade-slide-leave-active {
    transition: opacity var(--motion-reveal-duration) var(--ease-out);
  }
  .copy-link-btn:disabled svg { animation: spin 0.6s linear infinite; }
}

/* Border-box is explicit here: ui-field includes padding and a border. */
.upload-form,
.upload-form :deep(*) { box-sizing: border-box; }
.upload-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-inline-size: 0;
  inline-size: 100%;
  margin: 0;
  padding: 0;
}
.upload-form > * { min-inline-size: 0; max-inline-size: 100%; }
.upload-form .drop-area {
  min-block-size: 80px;
  margin: 0;
  padding: 16px;
  overflow-wrap: anywhere;
  border-color: var(--color-action);
  background: var(--color-soft);
}
.upload-form .track-name-input {
  inline-size: 100%;
  margin: 0;
  min-block-size: 44px;
  padding: 10px 12px;
}
.upload-form > label:not(.drop-area) { margin-block-end: -6px; font-size: var(--text-sm); }
.upload-categories { border-block-start: 1px solid var(--color-line); }
.upload-categories summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-block-size: 44px;
  padding: 8px 0;
  list-style: none;
  cursor: pointer;
  color: var(--color-ink);
  font-size: var(--text-sm);
}
.upload-categories summary::-webkit-details-marker { display: none; }
.upload-categories summary svg { inline-size: 20px; block-size: 20px; flex-shrink: 0; }
.upload-categories[open] summary svg { rotate: 180deg; }
.upload-categories summary:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: 2px; }
.upload-categories summary:active { background: var(--color-soft); }
@media (hover: hover) and (pointer: fine) {
  .upload-categories summary:hover { background: var(--color-canvas); }
}
.upload-categories-content :deep(.track-tag-option) { flex: 1 1 var(--category-column, 116px); }
.upload-categories-content :deep(legend) { display: none; }
.upload-form .upload-btn { inline-size: 100%; margin: 0; min-block-size: 44px; font-size: var(--text-sm); }
.upload-actions { display: flex; flex-direction: column; gap: 12px; }
.upload-recovery-actions {
  position: sticky;
  inset-block-end: 0;
  z-index: 1;
  border-block-start: 1px solid var(--color-line);
  padding-block-start: 4px;
  gap: 8px;
  background: var(--color-surface);
}
.upload-error :deep(summary) { scroll-margin-block: 8px; }
.upload-form:has(.upload-error details:focus-within, .upload-error details[open]) .upload-recovery-actions {
  position: static;
}
@media (max-height: 400px) {
  .upload-recovery-actions p { display: none; }
}
</style>
