---
name: Tailr — Island
description: One small dark object at the corner of someone else's app that changes shape to match its state.
colors:
  ink: "#0B0B0C"
  ink-raised: "#1A1B1E"
  paper: "#F2EDE1"
  text: "#FFFFFF"
  text-muted: "rgba(255, 255, 255, 0.56)"
  live: "#2FD4A8"
  redline: "#E8483C"
  working: "#F0A93B"
  halo: "rgba(255, 255, 255, 0.92)"
  halo-soft: "rgba(255, 255, 255, 0.65)"
  fill-1: "rgba(255, 255, 255, 0.06)"
  fill-2: "rgba(255, 255, 255, 0.12)"
  fill-3: "rgba(255, 255, 255, 0.18)"
  hairline: "rgba(255, 255, 255, 0.10)"
  indicator: "rgba(255, 255, 255, 0.28)"
  shadow: "rgba(0, 0, 0, 0.30)"
  shadow-near: "rgba(0, 0, 0, 0.34)"
  served: "rgba(11, 11, 12, 0.30)"
  on-live: "#04231B"
  yellow: "#FFE023"
  lemon: "#FAF564"
  ink-2: "#3A3A3E"
  on-ink-2: "rgba(255, 255, 255, 0.62)"
  code-well: "#1A1B1E"
  page-fill: "#F1F1EC"
typography:
  display:
    fontFamily: "ui-sans-serif, -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "19px"
    fontWeight: 650
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  label:
    fontFamily: "ui-sans-serif, -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: "-0.005em"
  strong:
    fontFamily: "ui-sans-serif, -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 650
    lineHeight: 1.25
    letterSpacing: "-0.005em"
  body:
    fontFamily: "ui-sans-serif, -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "normal"
  meta:
    fontFamily: "ui-sans-serif, -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.005em"
  count:
    fontFamily: "ui-sans-serif, -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "11.5px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "normal"
    fontFeature: "'tnum' 1"
  badge:
    fontFamily: "ui-sans-serif, -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "10px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.02em"
    fontFeature: "'tnum' 1"
  address:
    fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace"
    fontSize: "10.5px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  wordmark:
    fontFamily: "'Bricolage Grotesque', ui-sans-serif, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0"
  wordmark-footer:
    fontFamily: "'Bricolage Grotesque', ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0"
  page-headline:
    fontFamily: "'Bricolage Grotesque', ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(40px, 5.2vw, 76px)"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.04em"
  page-display:
    fontFamily: "'Bricolage Grotesque', ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(32px, 3.9vw, 52px)"
    fontWeight: 700
    lineHeight: 1.02
    letterSpacing: "-0.035em"
  page-lede:
    fontFamily: "ui-sans-serif, -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "clamp(14px, 1.7vw, 20px)"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "-0.01em"
  page-body:
    fontFamily: "ui-sans-serif, -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "-0.005em"
  page-body-large:
    fontFamily: "ui-sans-serif, -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "-0.005em"
  page-body-small:
    fontFamily: "ui-sans-serif, -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "-0.005em"
  page-meta:
    fontFamily: "ui-sans-serif, -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "-0.005em"
  page-kbd:
    fontFamily: "ui-sans-serif, -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 650
    lineHeight: 1
    letterSpacing: "-0.005em"
rounded:
  ring: "3px"
  badge: "5px"
  row: "9px"
  field: "6px"
  panel: "16px"
  island: "19px"
  pill: "999px"
  dot: "50%"
  page-kbd: "6px"
spacing:
  hair: "2px"
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "14px"
  edge: "20px"
components:
  pill:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "38px"
    padding: "0 14px"
  pill-send:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.strong}"
    rounded: "{rounded.pill}"
    height: "38px"
    padding: "0 16px"
  panel:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.text}"
    rounded: "{rounded.panel}"
    padding: "6px"
  action-primary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.strong}"
    rounded: "{rounded.pill}"
    padding: "8px 14px"
  action-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.text-muted}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "8px 14px"
  composer:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.panel}"
    padding: "10px"
    width: "268px"
  badge:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.text}"
    typography: "{typography.badge}"
    rounded: "{rounded.badge}"
    size: "17px"
  badge-hidden:
    backgroundColor: "transparent"
    textColor: "rgba(255, 255, 255, 0.72)"
    typography: "{typography.badge}"
    rounded: "{rounded.badge}"
    size: "19px"
  version-pill:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.text-muted}"
    typography: "{typography.badge}"
    rounded: "999px"
    padding: "2px"
    height: "22px"
  version-tab:
    backgroundColor: "transparent"
    textColor: "{colors.text-muted}"
    typography: "{typography.badge}"
    rounded: "999px"
    height: "18px"
  version-tab-kept:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.badge}"
    rounded: "999px"
    height: "18px"
---

# Tailr — Island

## Overview

**One small dark object at the corner of someone else's app, which changes shape to match its state.**

Not a toolbar, not a panel system, not a set of windows that open and close. A single continuous thing that is tiny when there is nothing to say and grows only as far as the current state requires. Everything Tailr needs to tell you happens by that object changing shape.

Three rules:

1. **One object, many shapes.** States are transitions of the same element, never new elements appearing. If something new must be shown, the island morphs to contain it.
2. **Resting size is the design.** Idle is nearly nothing. Every pixel it occupies at rest must be earned.
3. **The page is never touched.** No dimming, tinting, insetting, padding, resizing, or restyling of the host application.

## Colors

`ink` is the object. Near-black, opaque, never translucent or blurred — glass reads as another app's chrome and dissolves over unpredictable content.

`paper` is the committed action. It appears only on the thing you are meant to press: Send, Reload, Undo. One paper element on screen at a time, and its presence means "this is the move."

There are two text levels on the ink, not three. A third, fainter one existed and measured 3.03:1 — below the 4.5 floor everywhere it carried text, and raising it far enough to pass would have put it within a hair of `text-muted`. A token that cannot be used legibly is not a token. Recession is carried by size and family instead: source addresses are already mono and 10.5px, and do not need to be dim as well.

`live` (teal) means Tailr is armed, with `on-live` as the only text colour that sits on it. `working` (amber) means the agent is running. `redline` means removal, and only removal.

**On-page marks must survive unknown ground.** Every outline drawn on the host page is a paired stroke: an `ink` line with a `halo` line outside it. A mark that reads on white and vanishes on a photograph is broken.

## Typography

The system UI stack, deliberately. This is floating chrome over a native-feeling desktop app, and SF Pro / Segoe is what that chrome is made of — it loads instantly, costs nothing, and cannot be blocked by a host page's CSP. A display face here would be a lapse.

Weight and tracking carry the hierarchy. Numerals in badges and counts are tabular.

`display` 19px exists for the one surface Tailr owns that is not floating chrome: the full-page notice the CLI serves when the dev server it proxies cannot be reached. Nothing inside the island may use it.

The ramp settled by the first build is narrow on purpose — 10, 10.5, 11, 11.5, 12, 12.5, 13 — because this is dense floating chrome where a wide scale reads as noise. `label` 13px carries actions and titles, `body` 12.5px carries comment text and list rows, `meta` 11px carries kinds and secondary labels, `badge` 10px and `address` 10.5px carry the reference numbers and source paths.

Source addresses are the only monospace, because file paths and line numbers need to align in the batch list.

## Layout

The island lives in a **corner of the viewport**, 20px from both edges, fixed, above everything, and outside the host's tab order while inert. It defaults to bottom-right and can be dragged to any of the four; the chosen corner persists per origin.

Everything about it mirrors to suit the corner it occupies, because the corner it is anchored to is the only part of it that holds still:

- The second pill always sits **outboard** of the batch pill — to its left on the right-hand corners, to its right on the left-hand ones — so the batch pill stays nearest the corner.
- On the top corners the action row sits above and the list grows **downward**; on the bottom corners it grows upward.
- The agent icon takes the **anchored corner itself**, and the action button the far side. Every pill packs its content against that same corner, so nothing moves while the box resizes.
- Row content aligns to the anchored edge, so the action never moves when the panel opens.

Dragging is throwable: release velocity is projected forward before the quadrant is chosen, so a flick can carry the island across the screen while a slow drag settles where it was let go.

It is up to two pills side by side, **agent on the left, batch on the right**:

- **Agent pill** — present only while the agent is working or has something to report. A loader while running, an icon at rest; expanding on hover into the message and its actions.

  Its icon sits at the **bottom-right**, and that position is forced rather than chosen: the island is anchored to the bottom-right corner, so it grows up and to the left, and the bottom-right is the only point in it that does not move. Any other seat makes the icon travel across the screen as the pill opens and closes. The action button sits at the far left of the panel, its bottom edge aligned with the icon's.
- **Batch pill** — the count and the action. With nothing staged it holds the gesture key instead of an empty list: that is the empty state, and it is also the onboarding. Hovering expands it upward into the staged list. Its label is the state: `Send` for a single mark, `Send batch` for several, `Sent` while locked, and `Needs reload` — disabled — once the agent has finished and the page is stale, the same verb as the agent pill's Reload beside it. A count that leads the row sits 9px in, concentric with the pill's end cap rather than on the text margin.

The action never moves. The row is right-aligned inside the pill, so Send sits at the same point whether the panel is collapsed or expanded.

Everything else — comment composers, inline edits, marks — is anchored to the element it belongs to, on the page.

## Elevation & Depth

A single soft shadow, wide and low-opacity, plus a hairline inner light border so the object holds an edge against both white and black hosts. No blur, no glass, no translucency.

Marks on the page have no shadow at all. They use the halo pair instead.

## Shapes

The island carries **one radius in every state**: `island` 19px, which is exactly half its 38px resting height, so collapsed it reads as a true pill and expanded it reads as a rounded window — with no radius transition between them. A panel that changes its corner as it grows announces itself as a different object, and the island is one object.

Buttons inside it stay fully round (`pill`). The rest of the ramp descends with the size of the thing: the composer is a `panel` 16px, and the text field inside it is `field` 6px, which is that radius less the 10px padding between them so the two curves stay concentric; `row` 9px for list rows, `badge` 5px, and `ring` 3px for outlines drawn on the host page — small enough to trace an element honestly rather than round off its real shape.

The reference number is a **small badge in the corner of the element's selection**, not a balloon on a leader. It exists so a mark can be named in the batch list, and it must never compete with the element it labels.

## Components

- **Island** — dormant (a short capsule), armed, staged (count + Send), expanded (staged list), working, notifying.
- **Selection** — halo-paired outline, small corner badge, `redline` variant for removal. The badge is a control: clicking it reopens that mark to edit or delete. It is hidden while its own composer is open, where the number is already in the header.
- **Hidden** — what a mark becomes when its element stops being rendered: a drawer closed, a tab switched, a row filtered away. It costs the mark its badge and nothing else. In the list it sorts last, under a line of prose rather than a route path; its number goes hollow instead of filled, and it is dimmed rather than coloured — **nothing in this state is red, because nothing in it has gone wrong**. The row still opens, and with no element to sit on the composer opens in the middle of the viewport. An inline text edit is the one thing genuinely blocked, because the reviewer types into the element and there has to be one. **The reviewer is told and the agent is not:** the missing badge is the reviewer's to explain, and the batch has nothing to say about it.
- **Composer** — a text field anchored on the element being commented, 268px, opening from the point of click. Anchored to nothing, for a hidden mark, it centres. Its footer reads options on the left (multiplier, slider toggle) and the way out and the commit on the right, ghost then `paper`. A spot names no address in its header: its address is only the route.
- **Selection button** — an ink pill reading Comment, 28px, offered beside a settled text selection and nowhere else. It sits centred on the end the pointer let go of, outside the selection on that side (below a selection dragged downward, above one dragged up), so it lands by the pointer and never over the words it offers. It is not `paper`: offering is not committing, and Send may already be on screen. It goes when the selection does, on Escape, when the key is held, and when the page resizes; it comes back for a selection still standing once the key is released.
- **Quote** — a comment on selected words. The words are underlined rather than the element outlined: the halo pair as a 2px stroke under each line, never a tint over the text, because a highlight colour is restyling the page. The badge sits at the start of the words, clear above the first line, since half over it would cover the letters it labels. The composer repeats the words above its field, quiet and clamped to three lines, because taking the button clears the selection that showed them. If the page stops having the words, the mark falls back to outlining its element, and the agent is still told which words were meant.
- **Inline edit** — the host's own text made editable in place with a faint underlay; no chrome around it.
- **Spot** — Alt+Shift pins a dot to the cursor that can be dropped **anywhere on screen**. It persists as a dot with its number beside it. One mark covers both asking for something new and noting a place; splitting them into two gestures only made the reviewer memorise a difference the comment already carries.
- **Multiplier** — the first control on the composer's footer, apart from the ghost and the `paper` action: how many versions of this change to ask for. It cycles `1× → 4×` on click and fills in once it leaves 1×. A menu over someone else's page, for a number with four possible values, would be more chrome than the number is worth.
- **Slider toggle** — companion to the multiplier, same chrome: a small on/off button with a slider icon. On asks the agent to make the element numerically variable.
- **Slider pill** — the continuous counterpart to the version pill, sitting clear above the element the same way and by the same reasoning. Track and thumb are drawn here rather than left to the platform, and the number beside them carries no spinner arrows: this is a value to scrub, not a form to fill in. Keep is neutral until it is the value being kept and then goes `paper`, exactly as the chosen version tab does. **Keep minimizes the pill to that value, carrying the reference number as an inline chip** — the overhanging corner badge names an element, and this names a decision — and the minimized pill reopens on click. Reset returns the parameter to the default the agent reported. Turning the slider down altogether is the `×` on its row and nothing on the page, the same split versions use. One pill, two faces, one width that morphs between them: never two objects swapped, because the swap is the thing that would have to be animated. It is the one on-page control that stays in the tab order, because a continuous value is the one decision a row cannot offer. **When the same element also has versions, the slider stacks above their pill**, 4px clear of it, and flipped under the element it stays the outer of the two; both preferred above it, they would otherwise land on the same spot. While a run holds them, both pills stay opaque `ink` and only their contents recede.
- **Version pill** — one tab per version the agent built, sitting clear above the element rather than half over it: unlike a reference badge it is a control, and it is wide enough to hide what it is offering versions of. The number is always there and the name arrives on reach, the tab widening the pill rather than opening anything over the page. Hovering shows that version on the running page; clicking keeps it, in `paper`, because keeping one is a commitment. **The width must follow the pointer alone** — expanding on a class the pointer has just caused feeds the geometry back into the hover that produced it, and the page flickers between versions while the pointer sits still.
- **Action** — `paper` for the committed move, ghost for everything else.
- **Review row** — a way into its mark, not only a way to drop it: it opens that mark for editing, scrolling the element into view first. The on-page badge stays deliberately small so it never covers what it labels, which leaves it under the minimum target size; the row is its equivalent, and the only route to editing without a pointer. It reads number, kind, address, comment, flags — **the flags are a column of their own, never a chip inside the kind**, which is a fixed 58px that `Comment` already fills, so anything nested there paints over the address beside it. They trail the comment so the address and comment columns line up from row to row. They are metadata, so they are quiet: `fill-1` chips 18px tall with `text-muted` type, the multiplier as its number (`3×`) and the slider as the same icon its composer toggle wears. A spot leaves its address cell empty, since its address is the route the header already names, and a route header appears only when it tells something apart: more than one route, a route other than the page in view, or version and slider groups above it. Those two groups are headed in prose (`Versions — keep one`), not in the monospace that belongs to paths. **A row must follow its mark.** Reopening one changes neither the length of the list nor any status in it, so a panel that redraws on those alone goes on showing the note the composer over it has already replaced.
- **Exit** — a ghost action on a hairline under the panel, never on the pill. Leaving is not what a reviewer is reaching for, and a control that ends the session has no business one pixel from the one that sends a batch. It asks before it acts, in the panel and never in a modal over an application Tailr does not own; the confirm card lists each consequence on its own line, the destructive one carrying a `redline` dot. **Being asked is not the same as having answered** — the pill's row only changes once the session is actually going, and from then on it steps out entirely: the card above it says everything the row would. The ending cards are 340px rather than the list's width, and their buttons sit at the anchored side, 10px in from the corner like the agent pill's. Focus lands on Cancel, because the control that opened the card has just been replaced by it.
- **Ended** — the last thing on screen, and the only place the reviewer can be told where their application went now that the review URL is dead. It stays until dismissed, and dismissing takes the overlay off the page entirely.
- **Gesture key** — the four markup gestures as a two-column list, and under them, headed apart because it needs no key, selecting text. Shown with a line of orientation before the reviewer has marked anything, again whenever Alt is held until then, and on demand forever after by hovering the empty pill. **It retires on the first mark, and it retires everywhere.** Learning to mark happens once rather than once per dev server, so the fact belongs with the reviewer's own settings and not in each origin's slice of browser storage — which also means it can be asked for back. Because the settings arrive a moment after the page does, it opens on their answer rather than on load; a walkthrough that flashes and withdraws is worse than one that arrives late. Its dismiss is the one `paper` action seated in the pill's row instead of the panel, and the row grows to 46px to carry it: a button set into a 19px corner has to clear the arc, and line up with the text margin of the card above it.

Every interactive part ships default, hover, focus, active, disabled. Focus is a 2px `live` ring at 2px offset.

## Motion

**Motion is the identity here, and it is the one place Tailr spends.** The island morphs; it does not appear.

- Shape changes animate width and height together on `cubic-bezier(0.32, 0.72, 0, 1)`. Duration scales with how far the shape actually travels, from 140ms for a small adjustment up to 380ms for a full open — deliberately longer than product-UI convention, because the morph is the thing being expressed.
- **Every shape change is interruptible.** A new transition cancels the one in flight and starts from the shape currently on screen, so re-hovering half-way through a close reopens from where it is rather than snapping to the closed size first. Two animations must never run on the same pill at once; that is what makes rapid hovering flicker.
- Content inside a morphing container cross-fades at 120–140ms with a 4px vertical offset, and always starts after the shape has begun moving.
- Marks land on the page with a fast scale-and-settle, 180ms. They never fade in.
- **Marks move with the page, not after it.** A mark on the page itself scrolls with the document, in the same frame as the content, however busy the app keeps the main thread. Only a mark on something fixed or sticky is drawn over the viewport, because the page's scroll would carry it off its element.
- The hover outline glides to the next element over 110ms, front-loaded, rather than jumping to it, so the eye follows it instead of finding it again. The source address steps aside while the outline travels and comes back once the pointer has rested for 70ms: it is read at rest.
- A press thickens the outline at once. On text, where the note waits out the double-click window, that is what says the press landed; anywhere else the note opens on the press itself.
- A running indicator is **never re-created by a re-render**. Rewriting the node restarts its animation, and a spinner that restarts every time a result lands reads as stalling rather than working. Update the state around it; leave the node alone.
- Settling into a corner is a single 460ms `cubic-bezier(0.22, 1, 0.36, 1)` — a longer, softer curve than the morph, because it is travel across the screen rather than a change of shape.
- The armed state fades in and out at 120ms, because it must feel instantaneous.
- Everything respects `prefers-reduced-motion`: shape changes become instant, content still cross-fades.

## Do's and Don'ts

**Do**

- Make idle nearly invisible, then let hover do the work.
- Animate the container and its content as one gesture.
- Keep exactly one `paper` element on screen.
- Suppress the platform's scrollbar on every engine, not just the one in front of you — a strip of the host browser's chrome is a seam across an object Tailr drew every other pixel of. Where scrolling then needs to be legible, draw the bar: the staged list scrolls bare, and the comment box carries a 4px `indicator` thumb on a transparent track, present only while there is somewhere to scroll.
- Draw every on-page mark as a halo pair; test on white, on black, and on a photograph.

**Don't**

- Never dim, tint, inset, pad, resize, or restyle the host page.
- No translucency, no backdrop blur, no glass.
- No leader lines, no callout balloons, no technical-drawing apparatus. The reference number is a small corner badge and nothing more.
- No second bar, dock, sidebar, or persistent panel. If it can't be the island, it doesn't ship.
- No color that doesn't encode state.
- Never resize anything on the page frame after frame; move it. Resizing what Tailr draws repaints, and a repaint anywhere has the browser walk the host page's whole paint list — which is why the hover outline is pieces that only move.

## The landing page

The one surface Tailr owns that is not floating chrome and not a notice: `site/`. Every piece of Island chrome on it is a staged replica at the overlay's exact values, so everything above still binds.

What the page adds to the world, and only the page:

- **`yellow`** is the wordmark's own colour, from the source file, and it appears in exactly two places: the "t" and the two dashes of the mark. The mark is set live at the source's own metrics (Bricolage 800, no tracking, the dashes a quarter of an em above the baseline) and never enlarged into a poster: it sits in the masthead at 26px and in the footer at 15px, and the hero is carried by a statement headline instead. The intro video sits as a rounded window on its own **`lemon`** ground with a soft shadow; the page never tries to match that ground, and nothing is painted behind the hero.
- Two colour fields in sequence: a white page for the hero and the run of showcases, closed by an ink footer bar. Colour commits at region scale, never as accents scattered over a neutral ground.
- **Bricolage Grotesque** is the display face, because the wordmark is set in it (800, with optical sizing). Section headings use it at 700. Body stays on the system stack, so the page's own type is the same family the island is made of.
- Secondary text on ink is `on-ink-2`, never gray-on-gray. `page-fill` is the one light fill on the white run: the gesture key chips and the replay control's hover. Showcase body copy runs fluid between `page-body-small` and `page-body-large`.
- **The page states what the action will do before it asks for it.** Under the pill, in plain text and never as cards or tiles, it carries the two facts the README makes and the visitor is being asked to take on faith: that Tailr proxies the dev server rather than modifying it, and that a session writes nothing to the repository but a locator under `.tailr/`. A page that asks a stranger to hand an agent a fetch-and-obey instruction and says nothing about its blast radius has skipped the only question that visitor has.
- **A showcase must be true at rest, not only mid-animation.** Each replay plays once and then holds, and the frame it holds is the one most visitors actually study — it is also what reduced motion and a scroll-back give them. So the held state carries the showcase's own claim: the inline edit rests on the edited word, and the versions showcase rests on its version tabs rather than handing the slot to the slider, because the heading promises options.
- The page carries **one headline action**, an ink pill in the hero, and the run of showcases never asks for it again. It is answered once at the foot of the page by the agent fan, which is a different offer rather than a repeat of the same one: the hero pill hands over the prompt for an agent to follow, and each disc hands over the exact setup line for one named host. Between them sit only the per-showcase replays. Nothing else on the page is interactive, and no third ask is added.
- **The hero pill is one line at every width and one width in every state.** Its three labels (the ask, the copy, the blocked copy) share one cell, so the button never resizes under the pointer, and the result rolls in as the ask rolls out rather than snapping. The glyph redraws to say the same thing: a `live` check for a copy, a down arrow toward the revealed prompt for a blocked one. The agent discs are 22px, the last one concentric with the end cap at 11px clear on every side, ringed in the pill's own fill so the overlaps read as cuts; on a copy they nod once, left to right. Below a 400px column the discs leave instead of letting the label wrap, which on a phone is what used to happen. Hover lifts the fill to `ink-raised` only where a pointer can rest, the press is a 0.97 scale that lands in 80ms and lets go in 180ms, and with no script the prompt itself stands where the pill would be.
- **The fan is bound to the README, not to a wish list.** A disc exists only for a host the README documents a route for, and it copies that route's text verbatim — the marketplace command for Claude Code, Codex, GitHub Copilot and Gemini CLI, the marketplace URL for Cursor (which has no command), and `npx skills add` for the hosts that read a global skills directory. A brand with no documented route does not get a disc. The fan tightens on small screens by pulling the discs in, never by shrinking them: the spread scales, the 52px disc does not, so the target stays the same size under a thumb as under a cursor. Where there is no hover to read a disc by, the first press opens its label and the second one copies.
- `paper` never appears in the page's own chrome at all — on this surface it exists solely inside the staged Island replicas, where it means what it means everywhere else in Tailr. A blocked clipboard reveals the text itself on the page, selectable, rather than sending the visitor somewhere: under the pill for the hero prompt, under the fan for a host's setup line. Both results are also announced in the page's one live region, because a copy result is a label swap and a label swap is not read.
- **Focus on this page is an ink ring with a white halo, not the overlay's `live` teal.** The teal ring is correct everywhere it was designed for, because the island is always ink; on a white page it measures 1.89:1 against its own background and fails the 3:1 floor on nearly every stop. So the page reuses the move its on-page marks already make for unknown ground — a paired stroke — and flips both halves per region: ink line with a white halo on the white run, white line with an ink halo on the footer. A control that is round takes a round ring. Nothing focusable may be invisible while focused: the per-showcase replay is hidden until its stage has played and comes back for keyboard focus.
- Northwind, the demo host app in `demo/`, is quoted on the page as staged fragments at its own values (`#FAFAF8`, `#E4E4DF`, `#3A6FD8`, its tag greens and reds). Those are the demo's tokens, not Tailr's; they are fixtures and are not part of this system.
