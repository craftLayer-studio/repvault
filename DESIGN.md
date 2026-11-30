# DESIGN.md: RepVault visual system

## World: chalk, iron and kesari

A working gym, not a fitness app. The ground is chalk (warm off-white paper the desk register is printed on), the ink is iron black, and the one signal colour is kesari: the saffron orange of Indian signage and of the demo gym's name. Light mode is the default because every surface is used in a lit gym or on a phone in daylight; the landing hero sits on an iron-dark band to give the pitch weight.

## Signature move: the punch card

Attendance is drawn as a gym punch card: one square per day, stamped kesari when the member scanned in, an empty outline when they did not, today ringed. It carries the product's one idea (attendance predicts churn) and appears in three places:

- Landing hero: two real demo members side by side, one regular and one flagged.
- Member page: "Your last four weeks".
- Owner dashboard, Rescue list: a 14-day strip per at-risk member.

Component: `src/components/PunchCard.tsx` (SVG geometry, theme tokens only). The favicon and wordmark are a 3x3 card with six stamps.

## Theme

`kesari`, made with `astryx experimental theme editor` on top of `neutral` (`themes/kesari/`, app copy in `src/themes/kesari/`).

| Token / dial | Light | Dark | Why |
|---|---|---|---|
| accent | `#C2410C` | `#FB923C` | Kesari. White on the light fill passes 4.5:1; near-black on the dark fill |
| neutral | `#78716C` (warm stone) | | Chalk and iron, never blue-grey |
| `--color-background-body` | `#F4F1EA` | `#12100E` | Chalk page / iron page |
| `--color-background-surface` | generated | `#1C1916` | Deeper iron for the hero band |
| success / info | `#15803D` / `#0E7490` | | Checked in / neutral notices without a blue clash |
| corners | 6px | | Crisp, equipment-like, not bubbly |
| headings | semibold, tight (-0.02em) | | |

Type (UI UX Pro Max "Sports/Fitness" pairing): Barlow for every UI word, Barlow Condensed for headings and the display line only, loaded with `next/font` as `--font-barlow` and `--font-barlow-condensed` and read by the theme's font tokens. Heading sizes are fixed rem (2, 1.625, 1.3125, 1.125); display-1 is a clamp for the landing only. Numbers in tables and stats use tabular figures.

## Rules

- Accent marks actions, selection, stamps and the one flagged state. Never decoration.
- Dense data goes in Table and List rows, not card grids. One card per job on the dashboard (Rescue, Renew, Call).
- No eyebrows, no gradient text, no icon-card feature grids, no emoji.
- Every demo surface says it is a demo and names what is simulated.
