# Gesturely design system

Gesturely is a captioning instrument. People look *through* one part of it and work the other. The
design says which is which.

## Audit of the old interface (1 January 2027)

Seven routes, 1440×900 and 390×844, real Chrome. What made it look generated:

1. **Near-black page, one neon accent.** `zinc-950` and `cyan-400` on all seven routes, including pages that are only text.
2. **Card soup.** Every block was a 16 px rounded box with a grey border, often a box in a box in a box. Nothing ranked above anything else.
3. **Three icon cards in a row, then six more.** The home page was two template grids. Neither said what works today.
4. **Decorative grid backdrop** behind the home page, commented "sci-fi optical grid" in the source.
5. **Small monospace line above the headline**, joined with middle dots.
6. **Cyan meant five things:** button, selected tab, link, icon, and recognized sign.
7. **The caption was the quietest thing on the translator.** 20 px text in a box inside a card, under a dash in 36 px cyan.
8. **Empty black rectangles.** A camera that was off looked exactly like a camera that was broken.
9. **Walls of dashes.** The workspace showed more than 130 dashes before anyone pressed a button.
10. **Tiny grey text.** 10–11 px `zinc-500` for warnings people needed to read.
11. **A tangled diagram.** One arrow on the pipeline page crossed the whole chart, behind the boxes.
12. **Icons on all seven menu items**, none of which helped tell them apart.

## The idea

**Light body, black eyepiece, one yellow key.**

- The body of the instrument is a cool, pale enclosure. Forms, tables and controls live there.
- Black is only for what you look through or at: camera, captions, replays, the glasses view.
- Yellow is the output. Captions are yellow on black, a long-standing captioning convention, and the
  one key per screen that produces output (Start camera, Record, Speak) is the same yellow. Nothing else is.

## Color

Tokens live in `app/globals.css`. `.optic` redefines the same names for black surfaces, so a component
works on either one without variants.

| Token | Body | In `.optic` | Use |
| --- | --- | --- | --- |
| `canvas` | `#DFE3E4` | `#000000` | Page |
| `panel` | `#F3F5F5` | `#15191B` | One step up: drawer, tables, notices |
| `field` | `#FFFFFF` | `#15191B` | Inputs |
| `ink` | `#14191B` | `#FFFFFF` | Text, selected state |
| `soft` | `#465156` | `#B9C2C5` | Secondary text. 6.3:1 or better everywhere |
| `line` | `#737F84` | `#6C787D` | Control edges, 3:1 or better |
| `hair` | `#C2C9CB` | `#2C3336` | Structural rules only, never the edge of a control |
| `key` | `#FFD60A` | `#FFD60A` | Output. Always with an ink edge on the body, because yellow on grey is 1.1:1 |
| `ready` | `#0B5E3C` | `#6FE0A8` | Working now |
| `caution` | `#7A4300` | `#FFB86B` | Not trained, simulated, degraded |
| `error` | `#A1160F` | `#FF9C94` | Broken, recording |
| `guard` | `#1B4B8F` | `#9CC4FF` | Kept on this device, blocked by the privacy gate |
| `data` | `#2F6BB0` | `#6EC6FF` | Chart marks |

Measured contrast: body text 13.7:1, secondary text 6.3:1, status text at least 6.1:1, captions 14.9:1.
A status is never a color alone. `Badge` always has an icon and words.

## Type

- **Atkinson Hyperlegible Next** for everything people read. It was drawn so that `I`, `l` and `1`, or
  `O` and `0`, cannot be confused. This app prints single letters, so that matters here.
- **Atkinson Hyperlegible Mono** for measured values, coordinates and JSON only. Not for labels.

Both come through `next/font/google`, which downloads them at build time and serves them from this
site. Visitors never contact Google for fonts, and the service worker keeps them for offline use. If a
font cannot load, the system sans and mono are used. Building the site needs a network connection.

| Role | Size |
| --- | --- |
| Live caption | `clamp(1.75rem, 1.1rem + 2.6vw, 3.25rem)`, bold |
| Page title | `clamp(1.75rem, 1.4rem + 1.4vw, 2.5rem)` |
| Section title | 1.25rem |
| Body | 1rem |
| Labels, notes | 0.875rem. Nothing is smaller, except axis and table text at 0.8125rem |

Sentence case everywhere. No labels above headings. Numbers only on real sequences, such as the demo script.

## Layout

- Sections are separated by space and one hairline, not by boxes. A container means it is an instrument: viewfinder, drawer, drop zone.
- Layouts are uneven on purpose. The viewfinder gets what it needs, and controls get a fixed column.
- **Viewfinder:** black, 6 px corners, four frame lines that mark where hands should be. They are a guide, not an ornament: outside them, points get cut off.
- **Caption band:** joined to the bottom of the viewfinder, so the eye moves a short way from hands to words.
- **Keys:** 44 px or taller, 6 px corners, an ink edge, and they move down 2 px when pressed.
- On phones the control row stays at the bottom edge, within reach of a thumb.

## Motion

Motion only reports something that happened:

- A sign was added: a bar under the caption sweeps once (420 ms).
- A letter is being held: the same bar fills with the real hold progress.
- Recording is about to start: the countdown ring empties once a second.
- Something is loading: a slow shimmer.

With `prefers-reduced-motion: reduce`, all animation and transitions stop. Skeletons become a flat
surface, the ring becomes a number, and nothing that carries meaning is lost.

## Loading, empty, error, offline

- **Skeletons** copy the shape of the page and use the same layout classes, so nothing jumps. One `role="status"` with hidden text per group; the bars are `aria-hidden`.
- **Camera start** names its real step: asking for the camera, loading tracker files (with bytes), warming up, ready.
- **Empty** says what is missing and links to the next step.
- **Errors** say what happened and what to do. No apology, no dead end, no endless spinner.
- **Offline** says what still works and has a button to check again.

## Honest numbers

A number on screen is measured now, read from `config/metrics.json`, or read from a file the person
opened. Otherwise the screen says what is missing in words, such as "Not trained yet" or "Waiting for
camera". Scripted frames are always labelled "Simulated". Glasses and glove are always labelled as concepts.
