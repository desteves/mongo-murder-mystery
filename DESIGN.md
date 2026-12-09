---
name: MongoDB Murder Mystery
description: A friendly detective's case file for learning MongoDB queries, in MongoDB green on warm paper (slate at night).
colors:
  forest-green: "#00684a"
  spring-green: "#00ed64"
  field-green: "#266133"
  field-green-deep: "#1b4a27"
  warm-paper: "#fffbf4"
  slate-ink: "#001e2b"
  evergreen: "#023430"
  evidence-tint: "#d8f0cf"
  clue-mint: "#e6f9ee"
  clue-border: "#00a35c"
  clue-ink: "#0b3d20"
  caution-cream: "#fff3cd"
  caution-border: "#c79100"
  caution-ink: "#3b2f00"
  result-border: "#1c873c"
  hairline: "#cccccc"
  white: "#ffffff"
typography:
  display:
    fontFamily: "Young Serif, Young Serif Fallback, Georgia, serif"
    fontSize: "3.125rem"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "0em"
  headline:
    fontFamily: "Young Serif, Young Serif Fallback, Georgia, serif"
    fontSize: "1.875rem"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "0em"
  title:
    fontFamily: "Young Serif, Young Serif Fallback, Georgia, serif"
    fontSize: "1.4375rem"
    fontWeight: 400
    lineHeight: 1.3
    letterSpacing: "0em"
  body:
    fontFamily: "Atkinson Hyperlegible Next, Atkinson Fallback, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
  label:
    fontFamily: "Atkinson Hyperlegible Next, Atkinson Fallback, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
    lineHeight: 1.4
    letterSpacing: "0em"
  code:
    fontFamily: "JetBrains Mono, JetBrains Fallback, ui-monospace, Menlo, Consolas, monospace"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
rounded:
  sm: "4px"
  md: "8px"
  pill: "999px"
spacing:
  xs: "0.25rem"
  sm: "0.5rem"
  md: "1rem"
  lg: "2rem"
  xl: "3rem"
components:
  button-primary:
    backgroundColor: "{colors.field-green}"
    textColor: "{colors.white}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.field-green-deep}"
    textColor: "{colors.white}"
  nav-link-active:
    backgroundColor: "{colors.spring-green}"
    textColor: "{colors.slate-ink}"
    padding: "0.5rem 1rem"
  chip:
    backgroundColor: "{colors.warm-paper}"
    textColor: "{colors.forest-green}"
    rounded: "{rounded.pill}"
    padding: "0.3rem 0.7rem"
  chip-hover:
    backgroundColor: "{colors.spring-green}"
    textColor: "{colors.slate-ink}"
  query-card:
    backgroundColor: "{colors.warm-paper}"
    textColor: "{colors.slate-ink}"
    rounded: "{rounded.md}"
    padding: "16px"
  clue-message:
    backgroundColor: "{colors.clue-mint}"
    textColor: "{colors.clue-ink}"
    rounded: "{rounded.md}"
    padding: "0.75rem 1rem"
  error-help:
    backgroundColor: "{colors.caution-cream}"
    textColor: "{colors.caution-ink}"
    rounded: "{rounded.md}"
    padding: "0.75rem 1rem"
---

# Design System: MongoDB Murder Mystery

## Overview

**Creative North Star: "The Case File"**

The whole product is a detective's folder you work out of: warm paper, forest-green ink, headings set like the cover of a pulp paperback, and the working material (queries, results, clues, notes) laid on top like annotated evidence. It is playful and plainspoken: light-hearted noir with clear, kind instructions, never menacing. MongoDB's greens carry the identity (Spring Green as the one bright accent, Forest and Field Green for ink and actions), on warm paper by day and slate by night.

The interface is a learning tool first. Density is relaxed, text is large and legible (a body face chosen for low vision), and every screen exists to get the player to run, read or write the next query. Decoration is limited to one illustration and the serif voice; the rest is flat, bordered, tactile surfaces.

**Key Characteristics:**
- Warm paper and forest-green ink in light; slate with spring-green ink in dark (both follow the system setting).
- One display voice (Young Serif, a single weight) over one reading face (Atkinson Hyperlegible Next) and a code face (JetBrains Mono).
- Flat surfaces, 1px hairlines, small radii (4px to 8px); a soft shadow only on the query card.
- Spring Green is rare and meaningful: current location, focus, hover on a choice.
- Feedback speaks plainly: clue messages say what was found and what to do next; errors say the problem and a way out.

## Colors

A two-green identity on warm paper: ink greens for text and actions, one electric green for "you are here".

### Primary
- **Forest Green** (#00684a): link text, headings and the dark-mode accent surface in light theme; the ink of the identity.
- **Spring Green** (#00ed64): the single bright accent. Active nav link, step-navigator current step, hover on example chips, keyboard focus ring. Text on it is always Slate Ink (10.9:1). In dark theme it becomes the ink for headings and links.
- **Field Green** (#266133) and **Field Green Deep** (#1b4a27): the solid button fill and its hover; white text on both.

### Neutral
- **Warm Paper** (#fffbf4): page and card background in light theme. Never pure white for the page.
- **Slate Ink** (#001e2b): the dark-theme page background and the text color placed on Spring Green.
- **Evergreen** (#023430): site title in light theme, nav background in dark.
- **Evidence Tint** (#d8f0cf): text selection and the notes field, the "highlighter on paper" color.
- **Hairline** (#cccccc): 1px borders on cards, inputs and tables.
- **Result Border** (#1c873c): the green border around query results.

### Feedback
- **Clue Mint / Clue Border / Clue Ink** (#e6f9ee / #00a35c / #0b3d20): "you found something" messages.
- **Caution Cream / Border / Ink** (#fff3cd / #c79100 / #3b2f00): errors with a hint, beta notices and the stuck-state guidance. Warm, not alarm-red.

### Named Rules
**The One Bright Green Rule.** Spring Green marks position or focus, never decoration, and always carries Slate Ink text. If it appears more than twice on a screen, one of them is wrong.
**The Paper, Not White Rule.** The page is Warm Paper (or Slate at night); only inputs and the code editor are pure white, so the entry fields read as writable.

## Typography

**Display Font:** Young Serif (Georgia fallback, size-adjusted)
**Body Font:** Atkinson Hyperlegible Next (Arial fallback, size-adjusted)
**Code Font:** JetBrains Mono (Courier New fallback, size-adjusted)

**Character:** A pulp-paperback title over a deliberately legible reading face. The serif is warm and a little chunky; Atkinson was designed for low vision, so small text and numbers stay unambiguous; the mono keeps `l`, `1`, `I`, `0` and `O` apart in ObjectIds and names.

### Hierarchy
- **Display** (Young Serif 400, 3.125rem / 50px, 1.2): the site title only.
- **Headline** (Young Serif 400, 1.875rem / 30px, 1.2): section headings (`.item-title`, tagline), 24px and 20px on narrow screens.
- **Title** (Young Serif 400, 1.4375rem / 23px, 1.3): lesson sub-headings.
- **Body** (Atkinson 400, 1rem / 16px, 1.6): all reading text; bold is real (variable weight 700).
- **Label** (Atkinson 700, 0.875rem / 14px): nav, buttons, small card titles (`h3`, 1rem bold).
- **Code** (JetBrains Mono 400, 0.9375rem / 15px, 1.4): the editor, its placeholder, results (14px), inline `code` (0.92em).

### Named Rules
**The Single Weight Rule.** Young Serif has one weight. Headings never ask for bold (the browser would fake it); emphasis inside serif text is a rule (underline), not synthetic bold.
**The Prose Is Not Code Rule.** Monospace appears only for code, queries, results and ids. Plain-English fields (the agent question, the notes) use the body face.

## Layout

A single centered column, max 1280px with 2rem side padding, each lesson or task as a bordered "item" with 3rem between items. On wide screens (1024px and up) each item carries a thin green vertical rule at the left edge, a timeline running down the case. Mobile (under 768px) collapses to one column, 16px body, full-width buttons for easy tapping. The progress stepper sticks to the top while reading the walkthrough. Spacing is rem-based in a loose 0.25 / 0.5 / 1 / 2 / 3 rhythm: tight inside a card, generous between items, more space above a heading than below it.

## Elevation & Depth

Flat by default. Depth comes from 1px hairlines and tonal fills (paper on paper, mint for clues, cream for cautions). One soft shadow exists: the query card (`0 2px 5px rgba(0,0,0,0.1)`), because it is the working surface. Hover changes color, never lifts.

### Named Rules
**The Flat-By-Default Rule.** Surfaces carry no shadow at rest; only the query card has one, and nothing gains one on hover.

## Shapes

Small, practical radii: 4px on buttons, 6px on fields, 8px on cards and message boxes, pills (999px) only for example-question chips. Borders are full 1px outlines (never a one-sided bar). The single illustration is a rectangle with its natural edge; no masks or decorative cut-outs.

## Components

Tactile and plain: solid buttons, bordered cards, tinted message boxes.

### Buttons
- **Shape:** 4px radius, 8px 16px padding, bold label.
- **Primary:** Field Green (#266133) fill, white text.
- **Hover / Focus:** hover deepens to Field Green Deep (#1b4a27); keyboard focus is a 3px outline offset 2px on every control: Forest Green in the light theme (Spring Green on warm paper is only about 1.5:1) and Spring Green in the dark theme. Text-style actions ("Show hint", "Copy", "Table view") are underlined link-colored buttons.
- **Mobile:** full width.

### Chips (example questions)
- **Style:** pill, 1px Forest Green outline, Forest Green text on paper.
- **State:** hover fills Spring Green with Slate Ink text. They run the question on click.

### Cards / Containers (query card)
- **Corner Style:** 8px. **Background:** Warm Paper. **Border:** 1px Hairline. **Shadow:** the one soft shadow. **Internal Padding:** 16px, max width 600px.
- Results sit inside it in an off-white well (#f8f9fa) with a Result Border outline, mono 14px, scrollable to 300px.

### Inputs / Fields
- **Style:** white fill, 1px Hairline, 6px radius, mono for queries and body face for plain-English fields.
- **Focus:** Spring Green outline plus a soft green border glow. Placeholder before the editor loads has the same face, size and height.

### Navigation
- Top bar of text links separated by 1px green rules; the current page is a Spring Green fill with Slate Ink text; hover is a faint green tint. The walkthrough adds a sticky step navigator of rounded pills (current step Spring Green).

### Message boxes (clue, error, beta, objectives)
- Clue: Clue Mint fill, Clue Border outline, Clue Ink text, 8px. Error and beta: Caution Cream, Caution Border and Ink. Lesson objectives: faint green tint with a full Forest Green outline. Each opens with a bold sentence, then a plain next step.

### Hero illustration
- The detective-with-magnifier illustration above the fold, preloaded, sized to its slot (560px); the one decorative element.

## Do's and Don'ts

### Do:
- **Do** set every heading in Young Serif at weight 400 and body in Atkinson; put queries, results and ids in JetBrains Mono.
- **Do** put Slate Ink (#001e2b) text on Spring Green fills and white on Field/Forest greens; keep contrast at WCAG AA or better in both themes.
- **Do** show a 3px focus outline on every interactive element (Forest Green in the light theme, Spring Green in the dark theme) and keep everything operable by keyboard.
- **Do** keep surfaces flat with 1px hairlines and 4px to 8px radii; use the tinted message boxes for feedback.
- **Do** give every control a visible name and every image its dimensions so nothing shifts as fonts and images load.

### Don't:
- **Don't** use bold on Young Serif or put emphasis in the serif as faux bold.
- **Don't** use monospace for prose, buttons or plain-English fields.
- **Don't** add a one-sided colored bar to a box, gradient text, glassmorphism, or a hard offset shadow.
- **Don't** use Spring Green as a decorative fill or with white or green text on it.
- **Don't** shrink body text below 16px on phones, and don't introduce a fourth font family.
- **Don't** imply the product is an official MongoDB property in styling or copy (it is MongoDB-themed, personal).
