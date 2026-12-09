<template>
  <!-- A compact pill fixed to the bottom-right corner: it is one line tall so it covers as little as possible. -->
  <div class="case-timer" :class="{ collapsed: !isVisible }" role="group" aria-label="Case timer">
    <template v-if="isVisible">
      <span class="clock" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2.5M9.5 2.5h5" /></svg>
      </span>
      <span class="readout" role="timer" aria-label="Elapsed time">{{ formattedTime }}</span>
      <button type="button" class="icon-btn" :aria-label="isRunning ? 'Pause timer' : 'Start timer'" @click="toggleRun">
        <svg v-if="isRunning" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
        <svg v-else viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10-6.5a1 1 0 0 0 0-1.72l-10-6.5A1 1 0 0 0 8 5.5Z" /></svg>
      </button>
      <button type="button" class="icon-btn" aria-label="Reset timer" :disabled="time === 0" @click="resetTimer">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
      </button>
      <button type="button" class="icon-btn" aria-label="Hide timer" @click="toggleVisibility">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
    </template>
    <button v-else type="button" class="icon-btn solo" :aria-label="'Show timer (' + formattedTime + ')'" @click="toggleVisibility">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2.5M9.5 2.5h5" /></svg>
      <span v-if="isRunning" class="live-dot" aria-hidden="true"></span>
    </button>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

// Elapsed time is derived from a start timestamp, so it stays correct when the tab is throttled in the background or the
// page is reloaded while running (a plain setInterval counter under-counts in background tabs).
const base = ref(0); // seconds accumulated before the current run
const startedAt = ref(0); // epoch ms when the current run began, 0 when paused
const now = ref(Date.now());
const isVisible = ref(true);
let ticker = null;

const isRunning = computed(() => startedAt.value > 0);
const time = computed(() => base.value + (startedAt.value ? Math.max(0, Math.floor((now.value - startedAt.value) / 1000)) : 0));

const formattedTime = computed(() => {
  const h = Math.floor(time.value / 3600).toString().padStart(2, '0');
  const m = Math.floor((time.value % 3600) / 60).toString().padStart(2, '0');
  const s = (time.value % 60).toString().padStart(2, '0');
  return `${h}:${m}:${s}`;
});

const save = () => {
  try {
    localStorage.setItem('timer-time', String(base.value));
    localStorage.setItem('timer-started-at', String(startedAt.value));
    localStorage.setItem('timer-running', String(isRunning.value));
  } catch { /* storage blocked: the timer still works for this visit */ }
};

const startTicker = () => {
  clearInterval(ticker);
  ticker = setInterval(() => { now.value = Date.now(); }, 500);
};

const startTimer = () => {
  if (isRunning.value) return;
  now.value = Date.now();
  startedAt.value = now.value;
  startTicker();
  save();
};

const pauseTimer = () => {
  if (!isRunning.value) return;
  base.value = time.value;
  startedAt.value = 0;
  clearInterval(ticker);
  save();
};

const resetTimer = () => {
  base.value = 0;
  startedAt.value = 0;
  clearInterval(ticker);
  save();
};

const toggleRun = () => (isRunning.value ? pauseTimer() : startTimer());

const toggleVisibility = () => {
  isVisible.value = !isVisible.value;
  try { localStorage.setItem('timer-visible', String(isVisible.value)); } catch { /* ignore */ }
};

onMounted(() => {
  try {
    base.value = parseInt(localStorage.getItem('timer-time') || '0', 10) || 0;
    const wasRunning = localStorage.getItem('timer-running') === 'true';
    const saved = parseInt(localStorage.getItem('timer-started-at') || '0', 10) || 0;
    const savedVisible = localStorage.getItem('timer-visible');
    if (savedVisible !== null) isVisible.value = savedVisible === 'true';
    if (wasRunning) {
      startedAt.value = saved || Date.now(); // an older save had no timestamp: resume from now
      now.value = Date.now();
      startTicker();
    }
  } catch { /* storage blocked */ }
});

onBeforeUnmount(() => clearInterval(ticker));
</script>

<style scoped>
.case-timer {
  position: fixed;
  right: max(1rem, env(safe-area-inset-right));
  max-width: calc(100vw - 2rem);
  bottom: max(1rem, env(safe-area-inset-bottom));
  z-index: 1000;
  display: flex;
  align-items: center;
  gap: 0.125rem;
  height: 48px;
  padding: 0 0.25rem 0 0.75rem;
  background: var(--nav-bg-color);
  color: var(--text-color);
  border: 1px solid var(--header-color);
  border-radius: 999px;
}

.case-timer.collapsed {
  padding: 0;
  border-radius: 50%;
  width: 44px;
  justify-content: center;
}

.clock {
  display: inline-flex;
  margin-right: 0.35rem;
  color: var(--header-color);
}

.readout {
  min-width: 4.6rem;
  font-size: 1rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
}

/* Icon buttons: 44px targets inside the 48px pill; they override the global solid button style. */
.icon-btn {
  position: relative;
  display: inline-grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin: 0;
  padding: 0;
  background: transparent;
  color: var(--text-color);
  border: none;
  border-radius: 50%;
  cursor: pointer;
}

.icon-btn:hover:not(:disabled) {
  background: var(--nav-active-bg-color);
  color: var(--on-accent);
}

.icon-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.icon-btn.solo {
  width: 44px;
  height: 44px;
  color: var(--header-color);
}

.live-dot {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--nav-active-bg-color);
  border: 1px solid var(--nav-bg-color);
}

@media (max-width: 480px) {
  .case-timer {
    right: 0.5rem;
    bottom: max(0.5rem, env(safe-area-inset-bottom));
  }

  .readout {
    min-width: 4.2rem;
    font-size: 1rem;
  }
}
</style>
