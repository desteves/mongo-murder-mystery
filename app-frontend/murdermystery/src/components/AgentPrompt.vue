<template>
  <aside class="chat" :class="{ open }" aria-label="Case log with your detective sidekick" @keydown.esc="onEscape">
    <!-- Short announcements for screen readers (query results, copied): the log itself is polite, so these stay brief -->
    <div class="sr-only" role="status" aria-live="polite">{{ announcement }}</div>

    <button v-if="!open" ref="launcher" type="button" class="launcher" aria-controls="agent-chat-panel"
      @click="openPanel">
      <span aria-hidden="true">🕵️</span> Ask your sidekick
    </button>

    <div v-show="open" id="agent-chat-panel" class="panel">
      <div class="panel-head">
        <h2 class="panel-title"><span aria-hidden="true">🕵️</span> Case log</h2>
        <button type="button" class="head-btn" aria-controls="agent-chat-panel" aria-label="Close case log"
          @click="closePanel">Close</button>
      </div>

      <!-- What the case file already holds: the same clues as the Incident Notes checklist -->
      <div class="clue-strip" :class="{ flash: stripFlash }">
        <ul aria-label="Clues found so far">
          <li v-for="item in checklist" :key="item.key">
            {{ item.mark }} <span class="full">{{ item.text }}</span><span class="short">{{ item.short }}</span>
          </li>
        </ul>
        <p v-if="canTickClue" class="clue-hint">Run the evidence query to add it to your notes.</p>
      </div>

      <div ref="thread" class="thread" role="log" aria-live="polite" aria-label="Case log entries">
        <div v-if="!entries.length" class="intro">
          <p>
            Ask me about the case in plain English and I'll search the mystery data. Every finding lists the queries
            behind it, so you can learn how plain English becomes MongoDB.
          </p>
          <p class="chips-label">Lines of inquiry:</p>
          <div class="chips" role="group" aria-label="Example questions">
            <button v-for="example in examples" :key="example" type="button" class="chip" :disabled="loading"
              @click="send(example)">
              {{ example }}
            </button>
          </div>
        </div>

        <div v-if="remembered && !entries.length" class="intro">
          <p>I still remember the case from your earlier conversation, so you can ask a follow-up. Start a new conversation if you want me to forget it.</p>
          <span v-if="confirmNew" class="confirm">
            Forget this case?
            <button type="button" class="link-btn" :disabled="loading" @click="newConversation">Yes, forget</button>
            <button type="button" class="link-btn" @click="confirmNew = false">Keep</button>
          </span>
          <button v-else type="button" class="link-btn" :disabled="loading" @click="confirmNew = true">New conversation</button>
        </div>

        <div v-if="undo" class="intro" role="status">
          <p>Log cleared.</p>
          <button type="button" class="link-btn" @click="undoClear">Undo</button>
        </div>

        <details v-if="entries.length" class="start-over">
          <summary>Start over</summary>
          <div class="thread-tools">
            <button type="button" class="link-btn" :disabled="loading" @click="clearThread">Clear view</button>
            <span v-if="confirmNew" class="confirm">
              Forget this case?
              <button type="button" class="link-btn" :disabled="loading" @click="newConversation">Yes, forget</button>
              <button type="button" class="link-btn" @click="confirmNew = false">Keep</button>
            </span>
            <button v-else type="button" class="link-btn" :disabled="loading" @click="confirmNew = true">New conversation</button>
            <p class="tools-note">Clear view only hides this log. New conversation also makes the sidekick forget the case.</p>
          </div>
        </details>

        <ol v-if="entries.length" class="log">
          <li v-for="entry in entries" :key="entry.n">
            <h3 class="entry-q"><span class="entry-n">{{ entry.n }}.</span> {{ entry.q ? entry.q.text : 'Earlier question' }}</h3>

            <div v-if="entry.a" class="entry-a" :class="{ error: entry.a.error }"
              :role="entry.a.error && !entry.a.restored ? 'alert' : null" :aria-busy="entry.a.streaming ? 'true' : null">
              <p v-if="entry.a.error || entry.a.stopped" class="text">{{ entry.a.text }}</p>
              <div v-else class="answer">
                <template v-for="(block, b) in answerBlocks(entry.a)" :key="b">
                  <p v-if="block.type === 'p'">
                    <InlineParts :parts="block.parts" />
                  </p>
                  <div v-else-if="block.type === 'pre'" class="code-block">
                    <div class="code-head">
                      <button type="button" class="copy" :aria-label="`${copiedKey === `b${entry.ai}-${b}` ? 'Copied' : 'Copy'}, code`"
                        @click="copy(block.text, `b${entry.ai}-${b}`)">
                        {{ copiedKey === `b${entry.ai}-${b}` ? 'Copied' : 'Copy' }}
                      </button>
                    </div>
                    <pre><code>{{ block.text }}</code></pre>
                  </div>
                  <div v-else-if="block.type === 'table'" class="table-wrap">
                    <table>
                      <thead>
                        <tr><th v-for="(cell, c) in block.head" :key="c" scope="col"><InlineParts :parts="cell" /></th></tr>
                      </thead>
                      <tbody>
                        <tr v-for="(row, r) in block.rows" :key="r">
                          <td v-for="(cell, c) in row" :key="c"><InlineParts :parts="cell" /></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <component :is="block.type" v-else :start="block.start">
                    <li v-for="(item, n) in block.items" :key="n" :class="{ nested: item.depth > 0 }">
                      <InlineParts :parts="item.parts" />
                    </li>
                  </component>
                </template>
              </div>

              <details v-if="entry.a.queries && entry.a.queries.length" class="how" :open="isSlipOpen(entry.ai)"
                @toggle="slipState[entry.ai] = $event.target.open">
                <summary>Evidence: how I got this ({{ entry.a.queries.length }} {{ entry.a.queries.length === 1 ? 'query' : 'queries' }})</summary>
                <p v-if="slipClue(entry)" class="run-clue">
                  <strong>🎉 {{ slipClue(entry).title }}.</strong> {{ slipClue(entry).next }}
                  Your Incident Notes checklist on the Home page is updated.
                </p>
                <ol>
                  <li v-for="(q, j) in visibleQueries(entry)" :key="j">
                    <code class="query">{{ q.shell }}</code>
                    <span v-if="q.isError" class="failed"> (that one failed)</span>
                    <div class="query-actions">
                      <button v-if="canRun(q.shell)" type="button" class="copy" :aria-label="`${runLabel(q.shell)}, query ${j + 1}`"
                        :disabled="runs[q.shell] && runs[q.shell].loading" @click="run(q.shell, entry.ai)">
                        {{ runLabel(q.shell) }}
                      </button>
                      <button type="button" class="copy" :aria-label="`${copiedKey === `${entry.ai}-${j}` ? 'Copied' : 'Copy'}, query ${j + 1}`"
                        @click="copy(q.shell, `${entry.ai}-${j}`)">
                        {{ copiedKey === `${entry.ai}-${j}` ? 'Copied' : 'Copy' }}
                      </button>
                      <span v-if="!boxCanRun(q.shell)" class="ref-note">For reference: the query box can't run this</span>
                    </div>
                    <div v-if="runs[q.shell] && !runs[q.shell].loading" class="run-result" aria-live="off" :data-shell="q.shell">
                      <p v-if="runs[q.shell].error"><strong>{{ runs[q.shell].error }}</strong> {{ runs[q.shell].hint }}</p>
                      <template v-else>
                        <p v-if="runs[q.shell].count" class="run-meta">
                          {{ runs[q.shell].count }}
                          <button type="button" class="copy" :aria-label="`${resultCopyLabel(q.shell)}, query ${j + 1}`"
                            @click="copy(runs[q.shell].text, `r-${q.shell}`)">{{ resultCopyLabel(q.shell) }}</button>
                        </p>
                        <pre tabindex="0" aria-label="Query result"><code>{{ runs[q.shell].text }}</code></pre>
                      </template>
                    </div>
                  </li>
                </ol>
                <button v-if="entry.a.queries.length > 3" type="button" class="copy more-btn"
                  @click="moreState = { ...moreState, [entry.ai]: !moreState[entry.ai] }">
                  {{ moreState[entry.ai] ? 'Show fewer' : `Show ${entry.a.queries.length - 3} more` }}
                </button>
                <details v-if="entry.ai === lastAnswerIndex" class="run-help">
                  <summary>What can Run do?</summary>
                  <p class="how-note">
                    I only read the game data. Run works for find and count queries and shows the result here. The
                    <router-link to="/#experienced">query box</router-link> also runs distinct and getCollectionNames;
                    aggregate and vector-search queries are for reference only.
                  </p>
                </details>
              </details>

              <button v-if="(entry.a.error || entry.a.stopped) && entry.a.prompt && entry.ai === messages.length - 1 && !loading"
                type="button" class="retry" @click="retry(entry.ai)">Try again</button>
            </div>

            <div v-if="loading && entry === lastEntry" class="thinking" role="status">
              <span>💭 {{ status || 'Searching the case files…' }}</span>
              <span class="elapsed" aria-hidden="true">{{ elapsed }}s</span>
              <button type="button" class="retry" @click="stop">Stop</button>
              <span v-if="elapsed >= 20" class="slow-note">Still working. Some questions take a minute or two.</span>
            </div>
          </li>
        </ol>

        <div v-if="showEnding" class="ending" role="status">
          <p>
            <strong>You have the clues.</strong> Name the killer in
            <router-link to="/ai#solution" @click="onSolutionLink">Check your solution</router-link>.
          </p>
        </div>

        <div v-if="showFollowUps" class="follow-block">
          <p class="chips-label">Next line of inquiry:</p>
          <div class="chips follow-ups" role="group" aria-label="Suggested follow-up questions">
            <button v-for="q in followUps" :key="q" type="button" class="chip" @click="send(q)">{{ q }}</button>
          </div>
        </div>
      </div>

      <!-- Declarative WebMCP tool: an in-browser agent can fill "question" and submit this form -->
      <form ref="form" class="composer" toolname="ask_detective_agent"
        tooldescription="Ask the murder mystery AI assistant a plain-English question about the case. It can query the game database and answers with text plus the queries it ran (it streams its progress; the form resolves with the final answer)."
        @submit.prevent="onSubmit">
        <div v-if="!caveatSeen" class="caveat">
          <p>
            Beta: answers can be wrong. Please don't enter personal information.
            <router-link to="/about#limits">Details</router-link>
          </p>
          <button type="button" class="dismiss" @click="dismissCaveat">Got it</button>
        </div>
        <p v-else class="beta-line">Beta · answers can be wrong · <router-link to="/about#limits">Details</router-link></p>
        <p v-if="!caveatSeen" class="beta-line phone-only">Beta · answers can be wrong · <router-link to="/about#limits">Details</router-link></p>
        <label class="sr-only" for="agent-question">Your question for the sidekick</label>
        <textarea id="agent-question" ref="input" v-model="userPrompt" name="question" required rows="2"
          maxlength="512" placeholder="e.g. Show me the collections"
          toolparamdescription="A plain-English question about the murder case, up to 512 characters, for example: Show me the crime scene report."
          @keydown.enter.exact="onEnter" @keydown.ctrl.enter="onEnter" @keydown.meta.enter="onEnter"
          @keydown.up="onArrowUp"></textarea>
        <div class="composer-row">
          <span class="hint"><span class="keys">Enter to send · Shift+Enter for a new line</span><span v-if="userPrompt.length > 400"><span class="keys"> · </span>{{ 512 - userPrompt.length }} left</span></span>
          <button type="submit" class="send" :disabled="loading || !userPrompt.trim()">Send</button>
        </div>
      </form>
    </div>
  </aside>
</template>

<script>
import { h } from 'vue';
import apiService, { AGENT_RUN_URL, AGENT_API_KEY } from '@/services/api';
import { runAgentStream, warmAgentClient, AgentRunError } from '@/lib/aguiRun.js';
import { parseAnswer } from '@/lib/answer.js';
import { formatResult } from '@/lib/ejson.js';
import { explainError } from '@/lib/errors.js';
import { recordClue, clueMessage, clueChecklist, loadClues, CLUE_EVENT } from '@/lib/clues.js';
import { WIDE, OPEN_KEY, DOCK_CLASS as BODY_CLASS, initialOpen } from '@/lib/agentDock.js';

const ANIM_CLASS = 'agent-dock-anim'; // the page eases aside for the dock only after first paint, never during the initial layout

const SHEET_CLASS = 'agent-sheet-open'; // phones: the open sheet locks page scroll so a swipe on the log cannot move the page
const THREAD_KEY = 'mmm_agent_thread'; // sessionStorage: the log survives navigation and refresh, not a new tab
const SESSION_KEY = 'mmm_agent_session_id'; // localStorage: the agent's memory of the case
const STARTED_KEY = 'mmm_agent_started'; // localStorage: this browser has talked to the agent before
const CAVEAT_KEY = 'mmm_agent_caveat_seen'; // localStorage: the beta caveat was read once
const EARNED_KEY = 'mmm_agent_clue_queries'; // localStorage: queries that already earned a clue, so re-running one never counts twice
const THREAD_MAX = 30;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/; // what /agent/run accepts as a threadId
const RUNNABLE = /^db\.[A-Za-z_]\w*\.find\(/; // Run: find(...) and find(...).count(), both handled by /eval
const BOX_RUNNABLE = /^(db\.[A-Za-z_]\w*\.(find|distinct)\(|db\.getCollectionNames\()/; // what the solo query box can run
const EXAMPLES = [
  'Find the crime that happened on January 15, 2018 in MongoDB City',
  'Show me the witnesses mentioned in the crime report',
  'Find all suspects and their details',
  'What events did the main suspect attend?',
];
// Follow-ups skip the opening question and anything the player already asked, even worded differently (matched by topic).
const FOLLOW_UP_POOL = [
  { q: 'Summarize what we know so far', topic: 'summar' },
  { q: 'Which collection should I look at next?', topic: 'collection' },
  { q: EXAMPLES[1], topic: 'witness' },
  { q: EXAMPLES[2], topic: 'suspect' },
  { q: EXAMPLES[3], topic: 'event' },
];

const read = (storage, key) => {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
};
const write = (storage, key, value) => {
  try {
    storage.setItem(key, value);
  } catch {
    // storage full or blocked: the preference just will not persist
  }
};

// Renders the inline parts of an answer (text, **bold**, `code`) without any HTML parsing.
const InlineParts = {
  props: { parts: { type: Array, default: () => [] } },
  render() {
    return this.parts.map((part) => (part.t === 'code' ? h('code', part.v) : part.t === 'strong' ? h('strong', part.v) : part.v));
  },
};

function loadEarned() {
  try {
    const saved = JSON.parse(read(localStorage, EARNED_KEY) || '[]');
    return Array.isArray(saved) ? saved.filter((s) => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

// Only well-formed saved messages come back, so a stale or edited value cannot break the panel.
function loadThread() {
  try {
    const saved = JSON.parse(read(sessionStorage, THREAD_KEY) || '[]');
    if (!Array.isArray(saved)) return [];
    return saved
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
      .slice(-THREAD_MAX)
      .map((m) => ({
        role: m.role,
        text: m.text,
        error: !!m.error,
        stopped: !!m.stopped,
        n: Number.isInteger(m.n) ? m.n : undefined, // the entry number, kept so it stays a stable reference
        restored: true, // already seen once: do not announce a restored error again
        prompt: typeof m.prompt === 'string' ? m.prompt : undefined,
        queries: Array.isArray(m.queries)
          ? m.queries.filter((q) => q && typeof q.shell === 'string').map((q) => ({ shell: q.shell, isError: !!q.isError }))
          : [],
      }));
  } catch {
    return [];
  }
}

export default {
  name: 'AgentPrompt',
  components: { InlineParts },
  data() {
    return {
      open: initialOpen(),
      userPrompt: '',
      messages: loadThread(),
      loading: false,
      elapsed: 0,
      copiedKey: null,
      remembered: read(localStorage, STARTED_KEY) === '1',
      caveatSeen: read(localStorage, CAVEAT_KEY) === '1',
      clues: loadClues(),
      undo: null, // the cleared log, kept until the next question so Clear view can be undone
      confirmNew: false,
      slipState: {}, // assistant message index -> whether its evidence slip is open (default: only the newest)
      moreState: {}, // assistant message index -> whether all of its queries are listed (default: the first three)
      stripFlash: false,
      announcement: '',
      status: '', // what the agent is doing right now, from the stream ("Searching person…")
      runs: {}, // shell string -> { loading } | { text, count?, clue? } | { error, hint }
      sessionId: null,
      examples: EXAMPLES,
    };
  },
  computed: {
    // The flat message list read as a case log: each question is paired with the finding that answers it.
    entries() {
      const out = [];
      let current = null;
      this.messages.forEach((m, i) => {
        if (m.role === 'user') {
          current = { n: m.n ?? out.length + 1, q: m, qi: i, a: null, ai: -1 };
          out.push(current);
        } else if (current && !current.a) {
          current.a = m;
          current.ai = i;
        } else {
          current = { n: out.length + 1, q: null, qi: -1, a: m, ai: i };
          out.push(current);
        }
      });
      return out;
    },
    lastEntry() {
      return this.entries[this.entries.length - 1];
    },
    checklist() {
      return clueChecklist(this.clues);
    },
    allClues() {
      return this.clues.crime && this.clues.person >= 3;
    },
    // Offer the hint only while the crime report is missing and the log holds a query that Run can execute.
    canTickClue() {
      return !this.clues.crime && this.messages.some((m) => m.role === 'assistant' && m.queries?.some((q) => RUNNABLE.test(q.shell)));
    },
    showEnding() {
      return !this.loading && this.allClues;
    },
    // After a finding, offer a couple of questions the player has not asked yet.
    followUps() {
      const asked = this.messages.filter((m) => m.role === 'user').map((m) => m.text.toLowerCase());
      return FOLLOW_UP_POOL.filter(({ q, topic }) => !asked.some((a) => a === q.toLowerCase() || a.includes(topic)))
        .map(({ q }) => q)
        .slice(0, 2);
    },
    showFollowUps() {
      const last = this.messages[this.messages.length - 1];
      return !this.loading && !this.allClues && last && last.role === 'assistant' && !last.error && !last.stopped && this.followUps.length > 0;
    },
    // The newest finding that ran queries keeps its evidence open; older ones fold away.
    lastAnswerIndex() {
      for (let i = this.messages.length - 1; i >= 0; i--) {
        const m = this.messages[i];
        if (m.role === 'assistant' && m.queries && m.queries.length) return i;
      }
      return -1;
    },
  },
  watch: {
    open(value) {
      write(sessionStorage, OPEN_KEY, value ? '1' : '0');
      this.syncBodyClass();
      if (value) warmAgentClient(); // the streaming client loads on demand: start before the first question
    },
    messages: {
      deep: true,
      handler() {
        if (this.messages.some((m) => m.streaming)) return; // saved once the finding is complete, not on every streamed chunk
        write(sessionStorage, THREAD_KEY, JSON.stringify(this.messages.slice(-THREAD_MAX)));
      },
    },
  },
  created() {
    this.blocksCache = new WeakMap(); // parsed answers, so typing in the composer does not re-parse the log
    this.controller = null;
    this.timer = null;
    this.refreshClues = () => {
      const before = JSON.stringify(this.clues);
      this.clues = loadClues();
      if (before !== JSON.stringify(this.clues)) {
        this.stripFlash = true; // a brief mint highlight when the checklist changes
        setTimeout(() => (this.stripFlash = false), 1600);
      }
      // The checklist was reset on the Home page: queries may earn their clue again.
      if (!this.clues.crime && !this.clues.person) write(localStorage, EARNED_KEY, '[]');
    };
  },
  mounted() {
    // Generate or retrieve session ID from localStorage
    this.sessionId = this.getOrCreateSessionId();
    if (this.open) warmAgentClient();
    this.syncBodyClass();
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add(ANIM_CLASS)));
    // Fires only when the width crosses the docking breakpoint, not on every resize event.
    this.wideQuery = window.matchMedia(`(min-width: ${WIDE}px)`);
    this.wideQuery.addEventListener('change', this.onWidthChange);
    window.addEventListener(CLUE_EVENT, this.refreshClues);
    this.scrollThread();
  },
  beforeUnmount() {
    this.wideQuery?.removeEventListener('change', this.onWidthChange);
    window.removeEventListener(CLUE_EVENT, this.refreshClues);
    document.body.classList.remove(BODY_CLASS, SHEET_CLASS, ANIM_CLASS);
    this.controller?.abort();
    clearInterval(this.timer);
  },
  methods: {
    // On wide screens reserve room for the docked panel so it never hides page content.
    syncBodyClass() {
      document.body.classList.toggle(BODY_CLASS, this.open && window.innerWidth >= WIDE);
      document.body.classList.toggle(SHEET_CLASS, this.open && window.innerWidth < 600);
    },
    // Narrowing past the breakpoint turns the dock into a covering overlay: fold it away like a fresh narrow load.
    onWidthChange(event) {
      if (!event.matches) this.open = false;
      this.syncBodyClass();
    },
    openPanel() {
      this.open = true;
      this.$nextTick(() => this.$refs.input?.focus());
    },
    closePanel() {
      if (!this.open) return;
      this.open = false;
      this.confirmNew = false; // a pending "Forget this case?" does not outlive the panel
      // The close button is about to disappear: hand focus to the launcher so keyboard users are not dropped at the page top.
      this.$nextTick(() => this.$refs.launcher?.focus());
    },
    // Following the ending's link on a narrow screen folds the overlay away so the page behind it is visible.
    onSolutionLink() {
      if (window.innerWidth < WIDE) this.open = false;
    },
    // The first three queries of a finding, or all of them once "Show more" was pressed.
    visibleQueries(entry) {
      const all = entry.a.queries || [];
      return this.moreState[entry.ai] ? all : all.slice(0, 3);
    },
    // The clue message for a finding, shown once above its queries (earned by running any one of them).
    slipClue(entry) {
      for (const q of entry.a.queries || []) {
        const run = this.runs[q.shell];
        if (run && run.clue) return run.clue;
      }
      return null;
    },
    // Esc closes the panel, but not while an IME is composing and not while a draft sits in the box (it would look like lost work).
    onEscape(event) {
      if (event.isComposing) return;
      if (event.target?.tagName === 'TEXTAREA' && this.userPrompt.trim()) return;
      this.closePanel();
    },
    announce(text) {
      this.announcement = '';
      this.$nextTick(() => {
        this.announcement = text;
      });
    },
    dismissCaveat() {
      this.caveatSeen = true;
      write(localStorage, CAVEAT_KEY, '1');
    },
    /**
     * Generate or retrieve session ID for conversation memory
     */
    getOrCreateSessionId() {
      let sessionId = read(localStorage, SESSION_KEY);

      if (!sessionId || !ID_PATTERN.test(sessionId)) {
        sessionId = this.generateSessionId();
        write(localStorage, SESSION_KEY, sessionId);
      }

      return sessionId;
    },

    /**
     * Generate a unique session ID
     */
    generateSessionId() {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return crypto.randomUUID();
      }

      // Fallback for older browsers
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
      });
    },

    answerBlocks(message) {
      // Keyed on the message and its text: a message that is still streaming is re-parsed as its text grows, nothing else is.
      const cached = this.blocksCache.get(message);
      if (cached && cached.text === message.text) return cached.blocks;
      const blocks = parseAnswer(message.text);
      this.blocksCache.set(message, { text: message.text, blocks });
      return blocks;
    },

    // Enter and Ctrl/Cmd+Enter send (the query box uses Ctrl/Cmd+Enter); Shift+Enter makes a new line. While an IME is composing
    // (Japanese, Chinese, ...) Enter confirms the text instead. An empty box does nothing, rather than raising the browser's bubble.
    onEnter(event) {
      if (event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (!this.userPrompt.trim()) return;
      this.$refs.form.requestSubmit();
    },

    // Up-arrow in an empty box brings back your last question to edit and send again.
    onArrowUp(event) {
      if (this.userPrompt.trim()) return;
      const last = [...this.messages].reverse().find((m) => m.role === 'user');
      if (!last) return;
      event.preventDefault();
      this.userPrompt = last.text;
    },

    // Submitting the form (person or agent). When an agent invoked it, hand the answer (and the queries behind it) back.
    onSubmit(event) {
      const done = this.send(this.userPrompt);
      if (event?.agentInvoked && typeof event.respondWith === 'function') {
        event.respondWith(
          done.then((result) => {
            if (!result) return 'No answer.';
            const ran = result.queries.map((q) => q.shell);
            return ran.length ? `${result.reply}\n\nQueries the agent ran:\n${ran.join('\n')}` : result.reply;
          }),
        );
      }
    },

    // After a question or while waiting, show the newest line; after a finding, show where it starts so a long one is read from the top.
    scrollThread(toAnswerStart = false) {
      this.$nextTick(() => {
        const el = this.$refs.thread;
        if (!el) return;
        const target = toAnswerStart ? el.querySelector('.log > li:last-child .entry-a') : null;
        el.scrollTop = target
          ? Math.max(0, target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 8)
          : el.scrollHeight;
      });
    },

    // What went wrong, as { stopped, text }: every failure of a run is an AgentRunError with its own plain wording.
    describeFailure(error) {
      if (error instanceof AgentRunError) return { stopped: error.code === 'ABORTED', text: error.message };
      return { stopped: false, text: error?.message || 'Something went wrong. Please try again.' };
    },

    // Keeps the log following the stream only while the reader is at the bottom: scrolling up to reread is never fought.
    isNearBottom() {
      const el = this.$refs.thread;
      return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    },

    // Adds the question and the finding to the log; resolves to { reply, queries }, or null when nothing was sent.
    // The finding is added at once and fills in as the agent's events arrive.
    async send(text) {
      const prompt = String(text || '').trim();
      if (!prompt || this.loading) return null;
      this.open = true;
      this.undo = null;
      const number = this.messages.reduce((max, m) => (Number.isInteger(m.n) && m.n > max ? m.n : max), 0) + 1;
      this.messages.push({ role: 'user', text: prompt, n: number });
      this.messages.push({ role: 'assistant', text: '', queries: [], streaming: true });
      const msg = this.messages[this.messages.length - 1]; // the reactive message, updated in place as events arrive
      this.userPrompt = '';
      this.loading = true;
      this.status = '';
      this.elapsed = 0;
      this.timer = setInterval(() => (this.elapsed += 1), 1000);
      this.controller = new AbortController();
      const { signal } = this.controller;
      this.scrollThread();

      let latestText = '';
      let frame = 0;
      const paint = () => {
        frame = 0;
        const follow = this.isNearBottom();
        msg.text = latestText;
        if (follow) this.scrollThread();
      };
      const live = {
        onText: (value) => {
          latestText = value;
          if (!frame) frame = setTimeout(paint, 40); // batched: at most ~25 repaints a second, not one per chunk (and it still fires in a background tab)
        },
        onStatus: (line) => (this.status = line),
        onQueries: (queries) => {
          msg.queries = queries;
        },
      };

      let result;
      try {
        const data = await runAgentStream({ threadId: this.sessionId, prompt, signal, url: AGENT_RUN_URL, apiKey: AGENT_API_KEY, ...live });
        if (frame) clearTimeout(frame);
        Object.assign(msg, { text: data.reply, queries: data.queries, streaming: false });
        result = { reply: data.reply, queries: data.queries };
        this.remembered = true;
        write(localStorage, STARTED_KEY, '1');
        this.announce('Finding added to the case log.');
      } catch (error) {
        if (frame) clearTimeout(frame);
        // The question goes back into the box so nothing has to be retyped.
        if (!this.userPrompt) this.userPrompt = prompt;
        const { stopped, text: failure } = this.describeFailure(error);
        // Evidence gathered before the run stopped or failed stays visible: it is real, and the player can run it.
        const queries = error instanceof AgentRunError ? error.queries : [];
        const reply = stopped ? 'Stopped. Your question is back in the box if you want to change it.' : failure;
        Object.assign(msg, { text: reply, queries, streaming: false, prompt, ...(stopped ? { stopped: true } : { error: true }) });
        result = { reply, queries: [] };
      } finally {
        clearInterval(this.timer);
        this.controller = null;
        this.loading = false;
        this.status = '';
        this.scrollThread(true);
      }
      return result;
    },

    stop() {
      this.controller?.abort();
    },

    // Drops the failed question and its error, then asks again. A draft typed in the meantime is kept.
    retry(index) {
      const failed = this.messages[index];
      if (!failed?.prompt || this.loading) return;
      const draft = this.userPrompt === failed.prompt ? '' : this.userPrompt;
      const start = this.messages[index - 1]?.role === 'user' ? index - 1 : index;
      this.messages.splice(start, index - start + 1);
      this.slipState = {}; // message indexes shifted
      this.send(failed.prompt); // clears the box synchronously
      this.userPrompt = draft;
    },

    canRun(shell) {
      return RUNNABLE.test(shell);
    },

    boxCanRun(shell) {
      return BOX_RUNNABLE.test(shell);
    },

    // The newest finding's evidence is open until the player opens or closes any slip themselves.
    isSlipOpen(index) {
      return this.slipState[index] !== undefined ? this.slipState[index] : index === this.lastAnswerIndex;
    },

    resultCopyLabel(shell) {
      return this.copiedKey === `r-${shell}` ? 'Copied' : 'Copy result';
    },

    runLabel(shell) {
      const state = this.runs[shell];
      return state?.loading ? 'Running…' : state ? 'Run again' : 'Run';
    },

    // Runs one of the agent's find() queries through the same API as the query box and shows the result under it. Like the query
    // box, the first run of a query that returns the crime report or a person of interest shows the clue and ticks the Incident Notes.
    async run(shell, index) {
      if (this.runs[shell]?.loading) return;
      this.slipState = { ...this.slipState, [index]: true }; // the slip you ran something in stays open
      this.runs = { ...this.runs, [shell]: { loading: true } };
      let state;
      try {
        const data = await apiService.executeQuery(encodeURIComponent(shell));
        const first = Array.isArray(data) ? data[0] : null;
        let flag = null;
        if (first && typeof first === 'object' && first.isClue) {
          flag = first.isClue; // true = crime report, 1 = person of interest
          delete first.isClue; // the flag is for the game, not for reading
        }
        state = { text: formatResult(data) };
        if (flag) {
          state.clue = clueMessage(flag);
          const earned = loadEarned();
          if (!earned.includes(shell)) {
            recordClue(flag === true ? 'crime' : 'person');
            write(localStorage, EARNED_KEY, JSON.stringify([...earned, shell].slice(-50)));
          }
        }
        const count = Array.isArray(data) ? `${data.length} ${data.length === 1 ? 'document' : 'documents'}` : '';
        if (count) state.count = count;
        this.announce(`${state.clue ? `${state.clue.title}. ` : ''}Query returned ${count || 'a result'}.`);
      } catch (error) {
        const info = explainError(error.userMessage || error.message || 'Failed to run the query');
        state = { error: info.summary, hint: info.hint };
        this.announce(`Query failed. ${info.summary}`);
      }
      this.runs = { ...this.runs, [shell]: state };
      // Bring the result into view (it opens under the query, possibly below the visible part of the log).
      this.$nextTick(() => {
        const node = [...(this.$refs.thread?.querySelectorAll('.run-result') || [])].find((n) => n.dataset.shell === shell);
        node?.scrollIntoView({ block: 'nearest' });
      });
    },

    async copy(text, key) {
      try {
        await navigator.clipboard.writeText(text);
        this.copiedKey = key;
        this.announce('Copied');
        setTimeout(() => {
          if (this.copiedKey === key) this.copiedKey = null;
        }, 1500);
      } catch {
        // clipboard blocked: the query is still selectable on screen
      }
    },

    // Hides the log (Undo brings it back until the next question); the agent keeps its memory of the case under the same session.
    clearThread() {
      if (this.loading) return;
      this.undo = this.messages;
      this.messages = [];
      this.runs = {};
      this.slipState = {};
      this.userPrompt = '';
      this.announce('Log cleared. Undo is available.');
    },

    undoClear() {
      if (!this.undo) return;
      this.messages = this.undo;
      this.undo = null;
      this.announce('Log restored.');
    },

    // A fresh start: a new session id, so the agent no longer remembers the earlier conversation.
    newConversation() {
      if (this.loading) return;
      this.messages = [];
      this.runs = {};
      this.slipState = {};
      this.undo = null;
      this.confirmNew = false;
      this.userPrompt = '';
      this.sessionId = this.generateSessionId();
      write(localStorage, SESSION_KEY, this.sessionId);
      try {
        localStorage.removeItem(STARTED_KEY);
      } catch {
        // ignore
      }
      this.remembered = false;
      this.announce('New conversation started.');
    },
  },
};
</script>

<style scoped>
/* bottom leaves room for the floating case timer, which sits in the bottom-right corner of this page */
.chat { position: fixed; z-index: 20; right: 1rem; bottom: calc(max(1rem, env(safe-area-inset-bottom)) + 3.5rem); }

.launcher {
  width: auto; margin: 0; padding: 0.7rem 1.1rem; border-radius: 999px; font-size: 1rem;
  border: 1px solid var(--header-color);
}

.panel {
  display: flex; flex-direction: column;
  width: min(400px, calc(100vw - 2rem));
  height: min(680px, calc(100vh - 5.5rem));
  height: min(680px, calc(100dvh - 5.5rem - env(safe-area-inset-bottom)));
  background: var(--body-bg); color: var(--text-color);
  border: 1px solid var(--header-color); border-radius: 8px;
  overflow: hidden;
}

/* Docked: full height beside the page (the page reserves the space, see the unscoped rule below). */
@media (min-width: 1100px) {
  .chat.open { top: 1rem; }
  .chat.open .panel { height: 100%; }
}

/* Header, clue strip and composer carry a light tint of the brand green so the log reads as the paper in between. */
.panel-head, .clue-strip, .composer { background: color-mix(in srgb, var(--header-color) 9%, var(--body-bg)); }
.panel-head {
  display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;
  padding: 0.6rem 0.8rem; border-bottom: 1px solid var(--header-color);
}
.panel-title { margin: 0; font-size: 1.35rem; font-family: var(--font-display); min-width: 0; }
.head-btn {
  width: auto; margin: 0; padding: 0.3rem 0.6rem; background: transparent; color: var(--link-color);
  border: 1px solid var(--link-color); font-weight: normal; font-size: 0.875rem; white-space: nowrap;
}
.head-btn:hover { background: var(--nav-active-bg-color); color: var(--on-accent); }
.clue-strip { margin: 0; padding: 0.35rem 0.8rem; font-size: 0.875rem; border-bottom: 1px solid color-mix(in srgb, var(--text-color) 20%, transparent); transition: background-color 0.4s ease, color 0.4s ease; }
.clue-strip ul { display: flex; flex-wrap: wrap; gap: 0.1rem 1.1rem; list-style: none; margin: 0; padding: 0; }
.clue-strip .short { display: none; }
.clue-strip.flash { background: var(--clue-bg); color: var(--clue-ink); }
.clue-hint { margin: 0.25rem 0 0; }

.thread { flex: 1; overflow-y: auto; padding: 0.8rem; display: flex; flex-direction: column; gap: 0.7rem; }
.intro p { margin: 0; }

.start-over summary { cursor: pointer; font-size: 0.875rem; color: var(--link-color); }
.thread-tools { display: flex; flex-wrap: wrap; gap: 0.25rem 1rem; align-items: baseline; margin-top: 0.3rem; }
.confirm { display: inline-flex; flex-wrap: wrap; gap: 0.25rem 0.75rem; align-items: baseline; font-size: 0.875rem; }
.link-btn {
  width: auto; margin: 0; padding: 0.15rem 0; background: none; border: none; color: var(--link-color);
  font-weight: normal; font-size: 0.875rem; text-decoration: underline; cursor: pointer;
}
.link-btn:hover:not(:disabled) { background: none; text-decoration-thickness: 2px; }
.link-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.tools-note { flex-basis: 100%; margin: 0; font-size: 0.875rem; opacity: 0.85; }

/* The case log: numbered entries separated by hairlines. The question is the entry's heading, the finding sits under it. */
.log { list-style: none; margin: 0; padding: 0; }
.log > li { padding: 0.75rem 0; overflow-wrap: anywhere; }
.log > li + li { border-top: 1px solid color-mix(in srgb, var(--text-color) 22%, transparent); }
.log > li:first-child { padding-top: 0; }
.entry-q { margin: 0; font-family: var(--font-display); font-size: 1.25rem; font-weight: 400; line-height: 1.3; color: var(--header-color); }
.entry-n { font-family: var(--font-mono); font-size: 0.875rem; margin-right: 0.15rem; }
.entry-a { margin-top: 0.45rem; }
.entry-a.error { padding: 0.55rem 0.8rem; border-radius: 8px; background: var(--caution-bg); color: var(--caution-ink); border: 1px solid var(--caution-border); }
.entry-a p { margin: 0; }
.entry-a .text { white-space: pre-wrap; }
.thinking { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin-top: 0.45rem; }
.elapsed { font-family: var(--font-mono); font-size: 0.875rem; }

/* The finding: paragraphs, lists, tables, fenced code, **bold** and `code` rendered safely (see lib/answer.js). */
.answer p { white-space: pre-line; }
.answer p + p, .answer p + ul, .answer p + ol, .answer ul + p, .answer ol + p { margin-top: 0.5rem; }
.answer ul, .answer ol { margin: 0.5rem 0 0; padding-left: 1.25rem; }
.answer li.nested { margin-left: 1rem; list-style: circle; }
.answer code, .how-note code {
  font-family: var(--font-mono); font-size: 0.9em; padding: 0 0.25rem; border-radius: 3px;
  background: color-mix(in srgb, var(--text-color) 12%, transparent); overflow-wrap: anywhere;
}
.answer strong { font-weight: 700; }
.answer > * + * { margin-top: 0.5rem; }
.code-block { background: #fff; border-radius: 4px; }
.code-head { display: flex; justify-content: flex-end; padding: 0.1rem 0.6rem 0; }
.code-block pre, .run-result pre {
  margin: 0; padding: 0.4rem 0.5rem; border-radius: 4px; background: #fff; color: #000;
  font-family: var(--font-mono); font-size: 0.875rem; line-height: 1.4; max-height: 14rem; overflow-y: auto; overflow-x: hidden;
  white-space: pre-wrap; overflow-wrap: anywhere;
}
.code-block pre { border-top-left-radius: 0; border-top-right-radius: 0; padding-top: 0.1rem; }
.code-block pre code, .run-result pre code { padding: 0; background: none; font-size: inherit; }
.code-block .copy { margin: 0; color: #00684a; } /* sits on the white code well, so its color does not follow the theme */
.table-wrap { overflow-x: auto; }
.answer table { border-collapse: collapse; font-size: 0.9375rem; }
.answer th, .answer td { border: 1px solid color-mix(in srgb, var(--text-color) 28%, transparent); padding: 0.2rem 0.5rem; text-align: left; }
.answer th { font-weight: 700; }
.answer table { width: 100%; }
.answer td { overflow-wrap: anywhere; } /* long values (ids) wrap inside their cell instead of scrolling the table sideways */

/* Suggestions: plain rows, not pills (pills are for short chips; these run to two lines). */
.chips-label { margin: 0.6rem 0 0.3rem; font-size: 0.875rem; opacity: 0.85; }
.follow-block { align-self: stretch; }
.ending { padding: 0.6rem 0.8rem; border-radius: 8px; background: var(--clue-bg); color: var(--clue-ink); border: 1px solid var(--clue-border); }
.ending p { margin: 0; }
.ending a { color: inherit; text-decoration: underline; }
.follow-block .chips-label { margin-top: 0; }
.chips { display: flex; flex-direction: column; align-items: stretch; gap: 0.4rem; }
.chip {
  width: 100%; margin: 0; padding: 0.4rem 0.7rem; border-radius: 8px; background: transparent; color: var(--link-color);
  border: 1px solid var(--link-color); font-weight: normal; text-align: left; font-size: 0.9rem;
}
.chip:hover:not(:disabled) { background: var(--nav-active-bg-color); color: var(--on-accent); }

.retry {
  width: auto; margin: 0.5rem 0 0; padding: 0.2rem 0; background: none; color: inherit; border: none;
  font-weight: 700; font-size: 0.9rem; text-decoration: underline; cursor: pointer;
}
.thinking .retry { margin: 0; }
.retry:hover { background: none; text-decoration-thickness: 2px; }
.slow-note { flex-basis: 100%; font-size: 0.875rem; opacity: 0.9; }

/* Evidence: an evidence slip with the queries the agent ran, each one copyable (and runnable when it is a find). */
.how {
  margin-top: 0.6rem; padding: 0.5rem 0.7rem; font-size: 0.9rem; border-radius: 4px;
  background: var(--body-bg); color: var(--text-color); border: 1px solid color-mix(in srgb, var(--text-color) 35%, transparent);
}
.how summary { cursor: pointer; font-weight: 700; color: var(--header-color); }
.how ol { padding-left: 1.25rem; margin: 0.5rem 0 0; }
.how li + li { margin-top: 0.6rem; }
.how .query {
  display: block; padding: 0.3rem 0.4rem; border-radius: 3px; background: #fff; color: #000;
  font-family: var(--font-mono); font-size: 0.875rem; overflow-wrap: anywhere; white-space: pre-wrap;
}
.query-actions { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.25rem; }
.copy {
  width: auto; margin: 0.25rem 0 0; padding: 0.15rem 0; background: none; color: var(--link-color); border: none;
  font-weight: 700; font-size: 0.875rem; text-decoration: underline; cursor: pointer;
}
.query-actions { gap: 0.4rem 1.1rem; }
.query-actions .copy { margin: 0; }
.copy:hover:not(:disabled) { background: none; text-decoration-thickness: 2px; }
.copy:disabled { opacity: 0.6; cursor: progress; }
.more-btn { margin-top: 0.5rem; }
.run-help { margin-top: 0.5rem; }
.run-help summary { cursor: pointer; font-size: 0.875rem; color: var(--link-color); }
.run-result { margin-top: 0.4rem; }
.run-result p { font-size: 0.875rem; }
.run-clue { margin: 0 0 0.4rem; padding: 0.4rem 0.6rem; border-radius: 4px; background: var(--clue-bg); color: var(--clue-ink); border: 1px solid var(--clue-border); }
.ref-note { align-self: center; font-size: 0.875rem; opacity: 0.85; }
.run-meta { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.3rem; }
.run-meta .copy { margin: 0; }
.how-note { margin-top: 0.5rem; font-size: 0.875rem; }
.how-note a { color: var(--link-color); }
.failed { font-weight: 700; }

.composer { padding: 0.6rem 0.8rem; border-top: 1px solid var(--header-color); }
/* The beta caveat is a loud strip once, then a quiet line. */
.caveat { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin: 0 0 0.5rem; padding: 0.3rem 0.6rem; border-radius: 4px; font-size: 0.875rem; background: var(--caution-bg); color: var(--caution-ink); border: 1px solid var(--caution-border); }
.caveat a { color: inherit; }
.dismiss { width: auto; margin: 0; padding: 0.3rem 0.7rem; min-height: 32px; background: transparent; color: inherit; border: 1px solid currentColor; font-weight: 700; font-size: 0.875rem; white-space: nowrap; }
.dismiss:hover { background: color-mix(in srgb, currentColor 12%, transparent); }
.phone-only { display: none; }
.beta-line { margin: 0 0 0.4rem; font-size: 0.875rem; opacity: 0.85; }
.composer textarea {
  width: 100%; resize: none; box-sizing: border-box; padding: 0.5rem; border-radius: 6px;
  border: 1px solid #ccc; background: #fff; color: #000; font: inherit; font-size: 1rem;
}
.composer-row { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-top: 0.4rem; }
.hint { font-size: 0.875rem; opacity: 0.85; }
.send { width: auto; margin: 0; font-size: 1rem; }
.send:disabled { opacity: 0.5; cursor: not-allowed; }

/* Phones: a bottom sheet instead of a side panel. */
@media (max-width: 599px) {
  .chat { right: 0.5rem; bottom: calc(max(0.5rem, env(safe-area-inset-bottom)) + 3.25rem); }
  .panel { width: calc(100vw - 1rem); height: min(75vh, 640px); height: min(75dvh, 640px); }
  .head-btn, .chip, .send, .how, .how-note, .how .query, .copy, .retry, .hint, .caveat, .dismiss, .beta-line, .link-btn, .tools-note, .chips-label, .clue-strip, .elapsed, .code-block pre, .run-result pre, .run-result p, .answer table { font-size: 1rem; }
  .head-btn, .send, .chip, .copy, .retry, .dismiss, .link-btn { min-height: 44px; }
  .copy, .retry, .link-btn { display: inline-flex; align-items: center; }
  .start-over summary, .confirm, .ref-note { font-size: 1rem; }
  .start-over summary { display: flex; align-items: center; min-height: 44px; }
  .keys { display: none; }
  .panel-title { font-size: 1.15rem; }
  .answer code, .how-note code { font-size: 1em; }
  .clue-strip .full { display: none; }
  .clue-strip .short { display: inline; }
  .caveat { display: none; }
  .phone-only { display: block; }
}
</style>

<style>
/* Wide screens: the open panel docks on the right and the page makes room for it (not scoped: it styles #app). */
body.agent-dock-anim #app { transition: padding-right 0.2s ease-out; } /* the page eases aside for the dock instead of jumping (reduced motion turns it off globally) */
@media (min-width: 1100px) {
  body.has-agent-panel #app { padding-right: 440px; }
}
@media (max-width: 599px) {
  body.agent-sheet-open { overflow: hidden; }
}
</style>
