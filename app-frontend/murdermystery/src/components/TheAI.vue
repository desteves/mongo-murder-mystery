<template>
  <WelcomeItem>
    <template #heading>
      <div id="construction">
        <a href="#construction">🧪 Beta</a>
      </div>
    </template>

    <div class="beta-note">
      <strong>The AI Track is in beta.</strong> Answers can be wrong or incomplete, and the sidekick is rate limited
      (a few questions per minute). Double-check anything important with your own queries. Conversations are kept under a
      random id stored in your browser and deleted within 30 days; please do not enter personal information.
    </div>
  </WelcomeItem>

  <WelcomeItem>
    <template #heading>
      <div id="ai-intro">
        <a href="#ai-intro">✨ AI Track: Solve with Your Agent Sidekick</a>
      </div>
    </template>

    <div>
      Welcome to the AI Track! Solve the murder mystery by chatting with your sidekick: the chat opens beside this page, so you can read the case and ask questions at the same time. Your sidekick can query the database (crime, person, gymCheckin, socialEventCheckin collections) and use vector search to find connections between clues.
    </div>
    <br />
    <div>
      <strong>What is vector search?</strong> Vector search finds similar documents based on meaning rather than exact text matches. For example, it can find people with similar backgrounds, related events, or suspicious patterns even when the descriptions use different words.
    </div>
    <br />
    <div>
      <strong>The Plot:</strong> There's been a murder in MongoDB City, and the detective needs your help. The crime was a 💀 murder 💀 that occurred on 🗓️ January 15th, 2018 🗓️ in 📍 MongoDB City 📍. Start by asking your sidekick to explore the database and find clues!
    </div>
    <br />
    <div>
      <SelfTimer />
    </div>
  </WelcomeItem>

  <WelcomeItem>
    <template #heading>
      <div id="investigate">
        <a href="#investigate">🕵️ Start Your Investigation</a>
      </div>
    </template>

    <div>
      Ask your sidekick to investigate the murder mystery in the chat panel. The sidekick can query the database directly and use vector search to find connections. Start by finding the crime scene report for the murder on January 15, 2018 in MongoDB City, then follow the clues to track down suspects and witnesses.
    </div>
    <br />
    <div>
      <strong>Not sure what to ask?</strong> Click one of the example questions in the chat. Each answer shows the queries the sidekick ran, so you can learn how plain English becomes MongoDB. Closed the chat? Use the <strong>Ask your sidekick</strong> button at the bottom right to bring it back.
    </div>
    <br />
    <HintLadder />

    <div style="margin-top: 1rem;">
      <strong>💡 Follow the clues:</strong> The crime report will contain witness information and other details. Keep prompting your sidekick with specific questions about suspects, witnesses, and events to piece together what happened!
    </div>
  </WelcomeItem>

  <WelcomeItem>
    <template #heading>
      <div id="tips">
        <a href="#tips">💬 Tips for Working with Your Sidekick</a>
      </div>
    </template>

    <div>
      <strong>How the sidekick works:</strong> Your prompts are sent to an AI that can query the murder mystery database and perform vector search. The sidekick has access to crime, person, gymCheckin, and socialEventCheckin data through MCP tools, and can run semantic queries to find connections and patterns.
    </div>
    <br />
    <div>
      <strong>Best practices:</strong>
      <ul>
        <li>Keep prompts under 512 characters</li>
        <li>Mention the specific collection you want to search</li>
        <li>Be specific about dates, names, or IDs when filtering</li>
        <li>Ask follow-up questions based on what you discover</li>
        <li>Try using vector search to find similar patterns or related people</li>
      </ul>
    </div>
  </WelcomeItem>

  <WelcomeItem>
    <template #heading>
      <div id="solution">
        <a href="#solution">🎯 Check Your Solution</a>
      </div>
    </template>

    <div>
      Once you think you've identified the killer, check your answer here. Note: Your sidekick can't access the solution collection (it's restricted!), so you'll need to use this direct MongoDB query to verify.
    </div>
    <br />
    <MongoQueryPromptAuto title="Whodunnit?"
      subtitle="Update &quot;Jack&quot; to check if you guessed correctly. If the answer is correct, you'll see a congratulatory message. 🔐 This is a highly restricted collection that will only permit you to check the name of your suspect.🔐 "
      preFilledText='db.solution.find({ "name": "Jack" })' />
    <br />
    <div>
      Don't forget to <a class="boldlink" href="/about#social">brag</a> once you've cracked the case! 🎉
    </div>
  </WelcomeItem>

  <!-- The chat floats beside the page (fixed position), so it is mounted once for the whole AI Track. -->
  <AgentPrompt />
</template>

<script setup>
import WelcomeItem from './WelcomeItem.vue';
import AgentPrompt from './AgentPrompt.vue';
import MongoQueryPromptAuto from './MongoQueryPromptAuto.vue';
import SelfTimer from './SelfTimer.vue';
import HintLadder from './HintLadder.vue';
</script>

<style scoped>
.boldlink {
  font-weight: bold;
  text-decoration: underline;
}

a {
  text-decoration: none;
  font-weight: normal;
}

ul {
  margin-top: 0.5rem;
}

.beta-note {
  padding: 1rem;
  border-radius: 8px;
  margin-bottom: 1rem;
  background-color: var(--caution-bg);
  color: var(--caution-ink);
}
</style>
