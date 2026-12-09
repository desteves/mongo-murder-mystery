<template>
  <section class="incident-notes" aria-labelledby="incident-notes-title">
    <div class="incident-notes__header">
      <h3 id="incident-notes-title" class="item-title incident-notes__title">📓 Incident Notes</h3>
      <div class="incident-notes__actions">
        <button type="button" class="notes-button" @click="undo" :disabled="!canUndo">UNDO</button>
        <button type="button" class="notes-button danger" @click="clearNotes" :disabled="!hasNotes && !canUndo">CLEAR</button>
      </div>
    </div>

    <ul class="incident-notes__clues" aria-label="Clues found so far">
      <li v-for="item in checklist" :key="item.key">{{ item.mark }} {{ item.text }}</li>
    </ul>

    <p class="incident-notes__helper">
      Keep what you learn under the step it belongs to. Notes stay in this browser, even if you refresh.
    </p>

    <div v-for="field in FIELDS" :key="field.key" class="incident-notes__field">
      <label :for="`note-${field.key}`" class="incident-notes__label">{{ field.label }}</label>
      <textarea
        :id="`note-${field.key}`"
        class="incident-notes__textarea"
        rows="3"
        :value="notes[field.key]"
        :maxlength="MAX_LENGTH"
        :placeholder="field.placeholder"
        @input="handleInput(field.key, $event.target.value)"
      ></textarea>
      <span v-if="MAX_LENGTH - notes[field.key].length < 200" class="incident-notes__counter">
        {{ MAX_LENGTH - notes[field.key].length }} characters left
      </span>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { loadClues, clueChecklist, CLUE_EVENT } from '@/lib/clues.js';

// Clues the player has matched (saved by the query box, kept in this browser)
const clues = ref(loadClues());
const checklist = computed(() => clueChecklist(clues.value));
const refreshClues = () => { clues.value = loadClues(); };
onMounted(() => window.addEventListener(CLUE_EVENT, refreshClues));
onBeforeUnmount(() => window.removeEventListener(CLUE_EVENT, refreshClues));

// One box per step of the investigation, in the order the case unfolds (the same steps as the hints).
const FIELDS = [
  { key: 'report', label: 'Crime scene report', placeholder: 'What the report says: type, date, city and who it names.' },
  { key: 'witnesses', label: 'Witnesses', placeholder: 'Names, addresses and what each interview says.' },
  { key: 'suspect', label: 'Suspect', placeholder: 'Who the interviews point to, and the evidence for it.' },
  { key: 'other', label: 'Loose ends', placeholder: 'Anything else worth remembering.' },
];

const STORAGE_KEY = 'incident-notes-v2';
const HISTORY_KEY = 'incident-notes-history-v2';
const LEGACY_KEY = 'incident-notes'; // the earlier single notes box: carried over into "Loose ends"
const MAX_LENGTH = 999; // per box, the same cap the single box had, so nothing saved before is cut
const MAX_HISTORY = 3;
const GROUP_MS = 1500; // typing within this window is one undo step

const empty = () => Object.fromEntries(FIELDS.map((f) => [f.key, '']));
const normalize = (value) => {
  const out = empty();
  if (value && typeof value === 'object') {
    for (const f of FIELDS) if (typeof value[f.key] === 'string') out[f.key] = value[f.key].slice(0, MAX_LENGTH);
  }
  return out;
};

const notes = ref(empty());
const history = ref([]);
let lastChangeAt = 0;

const hasNotes = computed(() => FIELDS.some((f) => notes.value[f.key]));
const canUndo = computed(() => history.value.length > 0);

const persist = () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(notes.value));
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.value));
  } catch (error) {
    console.error('Unable to save notes', error);
  }
};

const pushToHistory = (snapshot) => {
  const last = history.value[history.value.length - 1];
  if (last && JSON.stringify(last) === JSON.stringify(snapshot)) return;
  if (history.value.length >= MAX_HISTORY) history.value.shift();
  history.value.push({ ...snapshot });
};

const handleInput = (key, value) => {
  const incoming = value.slice(0, MAX_LENGTH);
  if (incoming === notes.value[key]) return;
  const now = Date.now();
  if (now - lastChangeAt > GROUP_MS) pushToHistory(notes.value);
  lastChangeAt = now;
  notes.value = { ...notes.value, [key]: incoming };
  persist();
};

const undo = () => {
  if (!history.value.length) return;
  notes.value = normalize(history.value.pop());
  lastChangeAt = 0;
  persist();
};

const clearNotes = () => {
  if (!hasNotes.value) return;
  pushToHistory(notes.value);
  notes.value = empty();
  lastChangeAt = 0;
  persist();
};

onMounted(() => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      notes.value = normalize(JSON.parse(saved));
    } else {
      const legacy = localStorage.getItem(LEGACY_KEY);
      if (legacy) notes.value = normalize({ other: legacy });
    }

    const savedHistory = localStorage.getItem(HISTORY_KEY);
    if (savedHistory) {
      const parsed = JSON.parse(savedHistory);
      if (Array.isArray(parsed)) history.value = parsed.slice(-MAX_HISTORY).map(normalize);
    }

    persist();
  } catch (error) {
    console.error('Unable to load saved notes', error);
  }
});
</script>

<style scoped>
.incident-notes {
  border: 1px solid #ccc;
  padding: 1rem;
  border-radius: 0.75rem;
  max-width: 640px;
  width: 100%;
  margin: 0;
  background: var(--body-bg);
  color: var(--text-color);
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.1);
}

.incident-notes__header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem 1rem;
  flex-wrap: wrap;
}

.incident-notes__title { margin: 0; }

.incident-notes__actions { display: flex; gap: 0.5rem; }

.incident-notes__clues {
  display: flex; flex-wrap: wrap; gap: 0.25rem 1.25rem; list-style: none;
  margin: 0.75rem 0 0; padding: 0.5rem 0.75rem; border-radius: 0.5rem;
  background: color-mix(in srgb, var(--header-color) 9%, var(--body-bg));
  font-size: 0.95rem;
}

.incident-notes__helper { margin: 0.75rem 0; font-size: 0.95rem; opacity: 0.9; }

.incident-notes__field { margin-top: 0.75rem; }
.incident-notes__label { display: block; margin-bottom: 0.25rem; font-weight: 700; color: var(--header-color); }

.incident-notes__textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 0.6rem 0.75rem;
  border-radius: 0.5rem;
  border: 1px solid #ccc;
  background-color: #fff;
  color: #000;
  font-size: 1rem;
  font-family: var(--font-body);
  resize: vertical;
  min-height: 5.5rem;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.incident-notes__textarea:focus { border-color: #33c24b; }

.incident-notes__counter { display: block; margin-top: 0.2rem; font-size: 0.875rem; color: var(--header-color); }

.notes-button {
  width: auto;
  min-height: 44px;
  font-size: 1rem;
  margin: 0;
  background-color: #266133;
  color: #fff;
  padding: 0.5rem 1rem;
  border: none;
  border-radius: 0.5rem;
  font-weight: bold;
  cursor: pointer;
  transition: background-color 0.2s ease;
}

.notes-button:hover:not(:disabled) { background-color: #1b4a27; }
.notes-button:disabled { opacity: 0.6; cursor: not-allowed; }
.notes-button.danger { background-color: #8c1c13; }
.notes-button.danger:hover:not(:disabled) { background-color: #6f160f; }
</style>
