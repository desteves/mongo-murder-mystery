<template>
  <details class="hint-ladder" :open="startOpen">
    <summary><h3>🆘 Stuck? Take a hint</h3></summary>
    <p class="hint-intro">Hints come in three levels, from a nudge to the shape of the query. Open only as many as you need.</p>

    <div v-for="stage in stages" :key="stage.id" class="stage">
      <h4 class="stage-title">{{ stage.title }}</h4>
      <p v-for="(hint, i) in stage.hints.slice(0, level(stage.id))" :key="i" class="hint-text">
        <strong>Hint {{ i + 1 }}.</strong>{{ ' ' }}
        <code v-if="isCode(hint)" class="hint-code">{{ hint }}</code>
        <template v-else>{{ hint }}</template>
      </p>
      <button v-if="level(stage.id) < stage.hints.length" type="button" class="hint-btn" @click="reveal(stage.id)">
        Show hint {{ level(stage.id) + 1 }} of {{ stage.hints.length }}
      </button>
      <p v-else class="hint-done">That is every hint for this step.</p>
    </div>

    <p class="hint-footer">
      Still stuck? Ask the <router-link to="/ai#ai-intro">AI Track</router-link> a question in plain English, or follow the
      <router-link to="/walkthrough#start">walkthrough</router-link>.
    </p>
  </details>
</template>

<script setup>
import { ref } from 'vue';

const KEY = 'mmm-hints';

// No spoilers: nudge, then the fields to use, then the shape of the query (with placeholders, not answers).
const stages = [
  {
    id: 'report',
    title: '1. Find the crime scene report',
    hints: [
      'The report lives in the crime collection. List the collections first if you are not sure.',
      'Filter on the fields type, city and date. The date is stored as a number like 20180115.',
      'db.crime.find({ "type": "<type>", "city": "<city>", "date": <yyyymmdd> }) with the details from the plot.',
    ],
  },
  {
    id: 'witnesses',
    title: '2. Identify the witnesses',
    hints: [
      'The report names two witnesses. Find them in the person collection.',
      'Use the street or the first name from the report: addressStreetName, addressNumber and name are the useful fields. "The last house" means the highest number.',
      'db.person.find({ "addressStreetName": "<street>" }).sort({ "addressNumber": -1 }).limit(1), and a regular expression like /^<first name>/ for a name.',
    ],
  },
  {
    id: 'suspect',
    title: '3. Find the suspect',
    hints: [
      'Each witness has an interview field. Read both closely, and compare them.',
      'The interviews point to details you can look up in gymCheckin, socialEventCheckin and the person fields (vehicle, driversLicense). The schema diagram shows how they connect.',
      'Narrow one collection with the details from an interview (a date range, a name or a membership id), then look the people up in person. One query at a time; keep notes.',
    ],
  },
];

const state = ref(JSON.parse(localStorage.getItem(KEY) || '{}'));
const level = (id) => state.value[id] || 0;
// Collapsed by default; it stays open for a player who has already started revealing hints.
const startOpen = Object.values(state.value).some((n) => n > 0);
const isCode = (hint) => hint.startsWith('db.'); // a query shape, shown as code
const reveal = (id) => {
  state.value = { ...state.value, [id]: level(id) + 1 };
  try { localStorage.setItem(KEY, JSON.stringify(state.value)); } catch { /* ignore */ }
};
</script>

<style scoped>
.hint-ladder { margin-top: 1.5rem; padding: 1rem 1.25rem; border: 1px solid color-mix(in srgb, var(--text-color) 30%, transparent); border-radius: 8px; }
.hint-ladder summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; }
.hint-ladder summary h3 { display: inline; margin: 0; font-size: 1.1rem; }
.hint-ladder[open] > summary { margin-bottom: 0.5rem; }
.hint-intro, .hint-footer { margin: 0.5rem 0; }
.stage { margin-top: 1rem; padding-top: 1rem; border-top: 1px solid color-mix(in srgb, var(--text-color) 20%, transparent); }
.stage-title { margin: 0 0 0.4rem; font-family: var(--font-display); font-weight: 400; font-size: 1.1rem; color: var(--header-color); }
.hint-text { margin: 0.4rem 0; overflow-wrap: anywhere; }
.hint-code { display: block; margin-top: 0.3rem; padding: 0.4rem 0.6rem; border-radius: 4px; background: #fff; color: #000; font-family: var(--font-mono); font-size: 0.9rem; white-space: pre-wrap; }
.hint-btn { width: auto; margin: 0.4rem 0 0; padding: 0.35rem 0.9rem; min-height: 44px; font-size: 1rem; background: transparent; color: var(--link-color); border: 1px solid var(--link-color); font-weight: normal; }
.hint-btn:hover { background: var(--nav-active-bg-color); color: var(--on-accent); }
.hint-done { margin: 0.4rem 0 0; font-size: 0.9rem; opacity: 0.8; }
</style>
