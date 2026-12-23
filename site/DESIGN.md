# Site design system

The public site and the app share one identity: the logo, ink `#191A1B`, paper `#F8F7F2` and the vermilion seal. Colour roles come from `apps/web/src/styles/tokens.css`. This file holds what the site adds, and where it departs from the app's [MASTER.md](../apps/web/design-system/MASTER.md).

The app is a quiet tool for long use. The site has a few seconds to say what the product does. So the site may be larger, darker and more graphic, with the same ink.

## Exceptions to MASTER.md

| App rule | Site rule | Why |
| --- | --- | --- |
| Largest text is 36 px at weight 500 | Display sizes up to 88 px at weight 600 | A headline must be read in one glance |
| One paper ground per screen | A section may invert: ink ground in light, paper ground in dark | Bands separate parts of a long page without cards |
| The mark appears at logo size, and a page echoes it only as a margin rule | The bar and three rules may be drawn large, as layout. The logo itself is never redrawn | It is the one shape rivals do not have |
| The seal marks what went out or needs the user | The same meaning, drawn larger as a stamp. `claimed` is a filled seal, `ask` an outlined seal, `blocked` is ink with a line through it | The three answers must differ by shape and word, not only by colour |
| No movement on interaction | One staged moment per view, up to 400 ms. Hover still never moves anything | The stamp landing is the product in one gesture |
| Every vertical step is 12 or 24 px | The same unit, with steps up to 192 px between sections | A marketing page needs more air |

Everything else holds: 2 px corners, no shadows, no gradients, underlined ink links, no emoji, no second accent colour, no icons in coloured tiles, no card grids.

## Type

IBM Plex Sans 400, 500 and 600, and IBM Plex Mono 400 for commands, dates and verdict codes. No serif: three rivals open with a large one. Files are served from the site itself.

| Token | Size | Line | Tracking | Weight |
| --- | --- | --- | --- | --- |
| `--display-1` | clamp(2.5rem, 1.55rem + 4.05vw, 5.5rem) | 1.02 | -0.035em | 600 |
| `--display-2` | clamp(2rem, 1.6rem + 1.7vw, 3.25rem) | 1.08 | -0.025em | 600 |
| `--title` | 1.5rem | 1.25 | -0.01em | 600 |
| `--lead` | clamp(1.125rem, 1.05rem + 0.35vw, 1.375rem) | 1.5 | 0 | 400 |
| `--body` | 1.0625rem | 1.6 | 0 | 400 |
| `--small` | 0.9375rem | 1.5 | 0 | 400 |

Reading text keeps to 38 rem.

## Space and grid

Unit 12 px: 12, 24, 36, 48, 72, 96, 144, 192. Gutter 20 px on phones, 32 px from 768 px, 48 px from 1024 px. Twelve columns, at most 1200 px wide. Touch targets are at least 44 px.

## Imagery

Real screens of the app with invented data, real gate answers, and drawings made from the mark's bar and rules. No stock pictures, no invented screens, no generated people.

## Motion

`cubic-bezier(0.2, 0, 0, 1)`. 120 ms for hover, 200 ms for disclosure, 400 ms at most for the stamp. Nothing takes over the scroll. With reduced motion, everything shows in its final state.
