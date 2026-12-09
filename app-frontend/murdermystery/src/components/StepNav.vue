<template>
  <div class="stepnav" role="navigation" aria-label="Walkthrough progress">
    <ol>
      <li v-for="(step, i) in steps" :key="step.id" :class="{ current: active === step.id }">
        <a :href="'#' + step.id" :class="{ active: active === step.id, done: i < activeIndex }"
          :aria-current="active === step.id ? 'step' : undefined" @click.prevent="go(step.id)">
          <span class="num">{{ i < activeIndex ? '✓' : i + 1 }}</span> <span class="label">{{ step.label }}</span>
        </a>
      </li>
    </ol>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

// The lesson sections of the walkthrough, in order (their ids are on the page headings).
const steps = [
  { id: 'vocab', label: 'Vocabulary' },
  { id: 'query', label: 'Queries' },
  { id: 'find', label: 'find()' },
  { id: 'advanced', label: 'Digging deeper' },
  { id: 'go', label: 'Solve it' },
  { id: 'solution', label: 'Check' },
];

const active = ref('');
const activeIndex = computed(() => steps.findIndex((s) => s.id === active.value)); // -1 before the first step
let frame = 0;

const go = (id) => {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  history.replaceState(null, '', '#' + id);
};

// The current step is the last one whose heading has reached the upper third of the screen; before the first, none.
// (An IntersectionObserver band misses the case where no heading is on screen, which left a stale step highlighted.)
const update = () => {
  frame = 0;
  // At the very bottom the last sections cannot scroll up to the line, so anything on screen counts there.
  const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  const line = atBottom ? window.innerHeight - 40 : window.innerHeight * 0.3;
  let current = '';
  for (const step of steps) {
    const el = document.getElementById(step.id);
    if (el && el.getBoundingClientRect().top <= line) current = step.id;
  }
  active.value = current;
};
const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };

onMounted(() => {
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  update();
});
onBeforeUnmount(() => {
  window.removeEventListener('scroll', schedule);
  window.removeEventListener('resize', schedule);
  if (frame) cancelAnimationFrame(frame);
});
</script>

<style scoped>
.stepnav { min-width: 0; max-width: 100%; position: sticky; top: 0; z-index: 50; background: var(--body-bg); padding: 0.5rem 0; border-bottom: 1px solid var(--link-color); }
ol { list-style: none; display: flex; flex-wrap: wrap; gap: 0.25rem 0.75rem; padding: 0; margin: 0; font-size: 0.9rem; }
a { text-decoration: none; font-weight: normal; padding: 0.2rem 0.5rem; border-radius: 999px; display: inline-block; }
a.active { background: var(--nav-active-bg-color); color: var(--on-accent); font-weight: bold; }
a.done { opacity: 0.8; }

/* Phones: no sideways scrolling. Every step stays visible as a number; only the current step also shows its name
   (the other names stay available to screen readers). */
@media (max-width: 600px) {
  ol { font-size: 1rem; flex-wrap: nowrap; gap: 0.1rem; }
  li { flex: 0 0 auto; }
  li.current { flex: 1 1 auto; min-width: 0; }
  li.current a { max-width: 100%; }
  li.current .label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  a { min-height: 44px; min-width: 40px; display: inline-flex; align-items: center; justify-content: center; gap: 0.25rem; padding: 0.2rem 0.4rem; }
  a:not(.active) .label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
}
.num { display: inline-block; min-width: 1.2rem; text-align: center; font-weight: bold; }
</style>
