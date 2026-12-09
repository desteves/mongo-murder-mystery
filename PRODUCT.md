# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary: people new to MongoDB** (developers, analysts, students; they know a little SQL or nothing) who learn best by doing. They arrive curious, often on a laptop in a break between other work, and need to get a real query running within minutes and feel progress. Their job: run queries, read results, follow clues across collections, and name the killer.

**Secondary:**
- Experienced MongoDB users who skip the lessons and race the timer in the solo query box.
- AI-curious builders who use the AI Track to see how an agent turns plain English into MongoDB queries.
- AI agents and agentic browsers that read the site (`llms.txt`, WebMCP tools, an accessible page structure). Confirmed as an audience by the maintainer's agent-readiness work.

## Product Purpose

A free, hands-on game for learning MongoDB queries. A murder happened in MongoDB City on January 15, 2018; the player explores a real database, follows the clues and names the killer. It is practice, not a full course (it points to the free MongoDB University learning path for that). Success is a player who ran real queries, understood `find()`, filters, projection, sort and nested fields, and solved the case.

## Positioning

The queries run against a real MongoDB Atlas database, not a simulation, and the same crime, data and final check serve three tracks: a step-by-step Walkthrough, Solo play in a mongosh-style query box, and an AI Track (beta). The AI Track shows the queries the agent ran, so every answer teaches how plain English becomes a query. No accounts and nothing to install. The structure follows the SQL Murder Mystery that inspired it.

## Operating Context

- A single-page web app: Home (mission, solo query box, hints, incident notes, timer, solution check), Walkthrough (lessons with a progress stepper), AI Track, About.
- Players type mongosh-style read queries; results come back as JSON (relaxed Extended JSON, shown with `ObjectId("...")`-style literals) with a count, table view and copy.
- Clues are matched server-side: a crime-report match and witness/suspect matches produce a clue message and tick the Incident Notes checklist.
- The solution can only be checked (`db.solution.find({ "name": "..." })`); it cannot be browsed.
- Runs as three Google Cloud Run services (nginx frontend, Express API, a private MongoDB MCP server) behind Cloudflare, with a MongoDB Atlas cluster over a private connection. Every push to `main` deploys all three.
- The player's state lives in the browser (`localStorage`): timer, notes, hints opened, clues found, a random AI session id.

## Capabilities and Constraints

- Query box supports a small, read-only, mongosh-like subset: `find` (filter, projection, `limit`, `sort`), `count`, `distinct`, `db.getCollectionNames()`, and the restricted solution check. Queries are limited to 1,024 characters; results are capped at 30 documents; requests are rate limited (`/eval` 30/min, `/agent/run` 10/min plus a daily cap).
- Server-side JavaScript and write/join operators are rejected; EJSON `Code`/`DBRef` types are rejected.
- Data: collections `crime`, `person`, `gymCheckin`, `socialEventCheckin` (about 10,000 people and 1,200 crimes), a schema diagram, and a clue trail through witness interviews. Data is fictional ("all of the SSNs are made up").
- The AI Track is beta: Grove `gpt-6-luna` through a gateway, with read-only MongoDB tools via the MCP server; it cannot read the solution. Answers can be wrong and are rate limited.
- Privacy as stated on the About page: no accounts; queries and AI prompts are logged server-side for debugging and abuse prevention; AI conversations are stored under the random browser id and deleted automatically (the site promises "within 30 days").
- Terminology: "whodunnit", "crime scene report", "clue", "incident notes"; collections are called collections, records are documents.
- Open decisions: the exact retention of `agent_memory` (the TTL index must be verified in Atlas); whether to keep Cloudflare's automatic Web Analytics beacon.

## Brand Commitments

- The product is a personal, MongoDB-themed project by @desteves (MIT licensed), **not an official MongoDB product**. Copy must not imply official status or endorsement.
- Name: "MongoDB Murder Mystery" at mongomurdermystery.com.
- Existing identity is MongoDB-themed (MongoDB palette and tone, a playful detective illustration). Outbound links to mongodb.com carry UTM parameters via `withUtm()` with `utm_content=mmm`.
- Tone: friendly and playful, plain-spoken; the murder is fictional and light-hearted.

## Evidence on Hand

- The real dataset and a working query API; a schema diagram (`app-frontend/murdermystery/src/assets/mdb-schema.webp`) and the hero illustration (`public/hero-*.webp`).
- Public site, source (github.com/desteves/mongo-murder-mystery), `llms.txt`, and docs (`AGENTS.md`, `docs/AGENT_MEMORY.md`, `docs/AGENTIC.md`, `docs/RUNBOOK.md`).
- Absent and not to be fabricated: testimonials, player counts, completion times or success rates, customer logos, press quotes.

## Product Principles

1. **Learn by doing in real MongoDB.** Every screen should get a player to run, read or write a query quickly; explanation serves the next query.
2. **Never strand the player, never spoil the case.** Hints escalate from a nudge to the shape of the query; clue and error messages say what happened and what to do next.
3. **Say the limits plainly.** The query subset, the 30-result cap, the beta AI, and what is logged are stated in ordinary words where they matter.
4. **Anonymous, free and fast.** No accounts, no added trackers, quick first paint on a phone; state stays in the browser.
5. **Humans and agents are both first-class.** Everything works by keyboard and screen reader, and the page stays legible to AI agents (accessible names, `llms.txt`, WebMCP).

## Accessibility & Inclusion

- WCAG 2.2 AA minimum, in both light and dark themes (the site follows the system color scheme).
- Fully keyboard operable, including the query editor and the hint and zoom controls; visible focus; respects `prefers-reduced-motion`.
- Readable on phones (body text stays 16px) and usable with screen readers and agent accessibility trees (names for every control, a single `h1` per page).
