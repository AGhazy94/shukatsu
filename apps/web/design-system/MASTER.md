# Shukatsu design system (MASTER)

The look is an ink notebook. The record is written in the logo's ink on its paper. Vermilion, the seal, is the one colour with a meaning of its own: it marks what went out and what needs the user. The page has plenty of margin and ruled hairlines, and no ornaments.

- **Rules:** this file. A page with its own needs gets `pages/<page>.md`; its rules override this file for that page only.
- **Tokens:** `src/styles/tokens.css` is the single source; components never use raw hex.
- **Layout:** `src/components/layouts/shell.tsx` (header, nav indicator, menu, cross-faded `main`) and `page.tsx` (`PageHead`, `Sheet`, `Section`, `List`, `Item`). Every screen is a `PageHead` and a `Sheet`, so the logo, nav and h1 sit at the same x on every screen.
- **Theme:** System, Light or Dark, saved in the `shukatsu_theme` cookie (the port changes every launch, so `localStorage` would be lost); `index.html` applies it before first paint.
- **Living style guide:** `pnpm dev:web`, then open `http://localhost:5173/dev/design-system` (dev builds only). It shows every role and component in light, dark and system themes.
- **Language:** the app is English and left to right. There is no right-to-left mode. Arabic or other right-to-left data (a company name, a job title) is wrapped in `Bdi` (`components/ui/bdi.tsx`): a `<bdi>` so it cannot reorder the sentence around it, with `lang="ar"` or `lang="he"` when its first letter is in that script, so a screen reader reads it in that voice.

## Swapping in a custom design

1. **New colours:** change layer 1 (palette) in `tokens.css`, or point layer 2 (semantic roles) at different palette entries. Change all three theme blocks: light, the `prefers-color-scheme: dark` block and the `data-theme="dark"` block. The two dark blocks must stay identical.
2. **New font:** change `--font-sans` and `--font-mono` in `tokens.css` and the Google Fonts link in `index.html`. Load only the weights the scale uses.
3. **New shape, size or motion:** change the fixed scales (`--radius-*`, `--spacing-*`, `--text-*`, `--duration-*`, `--ease-standard`).
4. **New logo:** replace the files in `public/` and regenerate the paths in `src/components/ui/logo.tsx` from `public/logo.svg`, keeping them byte-identical.
5. **New component look:** edit only `src/components/ui/*`; features and routes use those components, so they follow.
6. Check `/dev/design-system` in both themes, run the contrast check, then work through the checklist below.

## Style

- **Ink on paper.** Ink `#191A1B` and paper `#F8F7F2` swap places between themes. Everything else is a warm tint between them, mixed in oklab and warmed to the paper's stone hue, so greys are neither yellow nor slate.
- **One meaning colour.** The seal marks what went out (a sent application, a round's sent count) and what needs the user (errors, destructive actions, items waiting on a decision). It is never decoration, never a link colour and never a background wash.
- **Stage inks.** The seven stages are low-chroma inks of one lightness, so a tracker full of stages still reads as ink on paper. Closed stages (rejected, withdrawn) are soft ink, and withdrawn is also struck through.
- **Hairlines, not boxes.** Sections open with a full-width ink rule and items inside are split by hairlines. A card with a border is for a lone form or a floating layer, not for grouping a page.
- **Flat.** No gradients and no shadows. Floating layers (dialogs, menus) get an ink edge instead.
- **Links are ink with an underline.** The underline is the affordance, so colour is never the only cue. Hover thickens the underline from 1 px to 2 px.

## Colour roles (Tailwind utility to meaning)

| Role | Light | Dark | Use |
| --- | --- | --- | --- |
| `background` | paper `#F8F7F2` | ink `#191A1B` | Page |
| `foreground` | ink `#191A1B` | paper `#F8F7F2` | Main text, section rules |
| `card` / `card-foreground` | `#FDFCF9` / ink | `#262523` / paper | Raised surfaces: inputs, dialogs, menus |
| `muted` (also `sunk`) | `#EFEDE9` | `#100F0E` | Sunk ground: code, row hover, skeletons, neutral tags |
| `muted-foreground` | `#676461` | `#A19F9B` | Soft text: hints, meta, dates |
| `border` | `#D6D4D0` | `#444340` | Hairlines between items (decorative) |
| `rule-strong` | `#817F7B` | `#787672` | Field edges and chip outlines (3:1 or more) |
| `ring` | ink | paper | Focus ring |
| `primary` / `on-primary` | ink / paper | paper / ink | Main action, links, selected state |
| `primary-hover` / `primary-press` | `#393836` / `#0B0B0B` | `#E0DEDA` / `#C8C6C2` | Filled button hover and press |
| `seal` / `on-seal` | `#B43826` / paper | `#EA8471` / ink | What went out, what needs you |
| `seal-hover` / `seal-press` | `#9A2B1B` / `#84241A` | `#F9A08F` / `#D06A57` | Seal button hover and press |
| `destructive` / `on-destructive` | seal / paper | seal / ink | Errors, delete; the same seal, because an error needs you |
| `success` / `on-success` | ink / paper | paper / ink | Saved, connected; success is said in words, not colour |
| `backdrop` | ink at 45% | black at 60% | Modal scrim |
| `stage-saved` | ink | paper | Stage tag |
| `stage-applied` | `#406286` | `#7C9BBC` | Stage tag, blue-black ink |
| `stage-assessment` | `#685884` | `#9E91B9` | Stage tag, violet ink |
| `stage-interview` | `#7E5829` | `#B59169` | Stage tag, sepia ink; also the "gap" note on a lead |
| `stage-offer` | `#36694F` | `#75A188` | Stage tag, green ink |
| `stage-rejected` / `stage-withdrawn` | `#615E5B` | `#A19F9B` | Closed stages; withdrawn is struck through |

Every text pair passes 4.5:1 in both themes. Stage text sits on a 12% tint of itself and passes 4.5:1 on that tint, also on a hovered (sunk) tracker row (lowest: interview on a hovered row in light, 4.60:1). Field edges and the focus ring pass 3:1 against the page and against raised surfaces.

## Typography

- **Fonts:** IBM Plex Sans 400, 500 and 600 for reading; IBM Plex Mono 400 and 500 (`font-mono`) for dates, counts, URLs, parameters and file names. Both come from Google Fonts under SIL OFL 1.1. There is no 700; use 600 for emphasis.
- **Scale:** every size sits on a 24 px line.

| Use | Size / weight | Utility |
| --- | --- | --- |
| Page title | 36 / 500, 48 px line, tracking -0.015em | `text-title` |
| Empty-state and drop headings | 24 / 600 | `text-2xl font-semibold` |
| Section heading | 20 / 600 | `text-h2 font-semibold` |
| Item title | 16 / 600 | `text-base font-semibold` |
| Body | 16 / 400 on 24 px (16 px also stops iOS zoom in inputs) | `text-base` |
| Controls | 15 / 500 | `text-control font-medium` |
| Small text, data | 14 | `text-sm`, `font-mono text-sm` |
| Labels | 12 / 600, capitals tracked 0.08em | `text-label uppercase` |

- Figures are tabular everywhere (`tabular-nums` on the body), so counts update in place without shifting.

## Spacing, shape, motion

- **Rhythm:** every vertical step is half a line (12 px) or a whole line (24 px). Sections are two lines apart. Reading text keeps to one 42 rem measure (`max-w-measure`).
- **Controls:** `h-control` 44 px, the minimum touch target. `h-control-sm` 36 px only for dense toolbars.
- **Shape:** every corner is 2 px, like the mark. `rounded-control`, `rounded-card` and `rounded-pill` all resolve to 2 px; prefer `rounded-control` in new code. Round dots (`rounded-full`) are allowed for status dots only.
- **Logo size:** `h-logo` 22 px, `h-logo-sm` 18 px below 480 px.
- **Motion tokens:** `duration-press` 80 ms, `duration-fast` 120 ms, `duration-exit` 140 ms, `duration-fade` 150 ms, `duration-stamp` 160 ms, `duration-base` 200 ms, one curve `ease-standard` (`cubic-bezier(0.2, 0, 0, 1)`). Exits are faster than entries. There are no spring curves.
- **Reduced motion:** `tokens.css` turns every transition, animation and view transition off under `prefers-reduced-motion: reduce`. Components still add `motion-reduce:` where they animate.
- **Scrollbar:** `scrollbar-gutter: stable` on `html`, so short and long screens put the header in the same place.

### Micro-interactions

Colour over movement. No interaction changes a box's size or position.

- Hover on buttons, links, nav and rows changes colour or ground in `duration-fast`. Press goes to a darker fill in `duration-press`. Focus shows at once.
- Nav: one indicator slides under the current item in `duration-base`. Weights never change between items.
- Screen change: only `main` cross-fades (out in `duration-exit`, in in `duration-fade`) through the View Transitions API, with a plain swap as the fallback. The header stays drawn. Switching theme cross-fades the page in `duration-fade`.
- Disclosures open on grid rows from 0fr to 1fr in `duration-base` and close in `duration-exit`; the caret turns.
- Busy buttons keep their width: the busy label and spinner share the label's cell, the button is disabled until done, then the result word fades in.
- Fields: on focus the edge turns ink and doubles inside the box (`border-foreground` plus `inset-ring`), so nothing moves. Errors appear on blur and clear on the first valid keystroke.
- Checkboxes and radios: only the mark draws in (opacity, and scale from 0.8) in `duration-fast`.
- The seal stamps in (opacity, and scale 0.9 to 1) in `duration-stamp`, only when something went out.
- Rows: a sunk ground on hover. Secondary actions (Edit, Delete, Open) appear by opacity on hover or keyboard focus and are always shown on touch screens.
- Delete leaves an "Undo" line in the row's place for 6 s. Delete everything keeps its typed confirmation.
- Copy shows "Copied" for 2 s. Loading uses skeletons, never a centred spinner. Empty states never move.

## Components (`src/components/ui`)

| Component | Variants | Notes |
| --- | --- | --- |
| `Button` | primary (filled ink), secondary (ink outline, fills on hover), text (underlined), seal, seal-text, icon · `busy` + `busyLabel` | The busy label shares the label's grid cell, so the width never changes; `buttonClass()` styles router links as buttons |
| `FileButton` | the `Button` variants | A file picker drawn as a button; the focus ring shows on the label |
| `Field` | label, hint, error · `labelClassName` | Error wires `aria-invalid` and `aria-describedby`; edge is `rule-strong` |
| `Alert` | info, success, error · `focusOnMount` | A ruled left margin, not a tinted box. Error uses `role="alert"` and takes focus after a failed submit |
| `Badge` | neutral and one per stage | Square tag on a 12% tint; withdrawn is struck through, so colour is not the only signal |
| `SealMark` | none | The 8 px seal square before a status that needs the user |
| `Link` | none | Router link, ink with an underline, visible focus |
| `Select`, `Textarea` | label, hint, error | Share `controlClass` with `Field` |
| `Choice` | radio, checkbox | 44 px row; the box stays put and only the mark draws in; the checked label is set in 600 |
| `ChipInput` | default, excluded | Square outlined chips; Enter adds, optional suggestions and validation. Text left in the field is added when focus leaves, after a pointer press ends, so the click still lands |
| `Chips` | none | The same square outlined chips, read-only, in a labelled list; a long value wraps inside its chip |
| `CopyField` | none | Mono value on the sunk ground with Copy; "Copied" for 2 s and a one-beat highlight |
| `Skeleton`, `LoadingBlock` | none | `LoadingBlock` is a labelled `role="status"` region shaped like label-and-line rows |
| `EmptyState` | none | Left-aligned: a 24 px heading and what will appear; no icon |
| `Dialog`, `DialogActions` | none | Native modal `<dialog>` with an ink edge and the `backdrop` scrim; actions right-aligned |
| `toast`, `Toaster` | none | One short status line at the foot of the page |
| `Logo` | none | The wordmark from `public/logo.svg`, inline, filled with `currentColor` |
| `Bdi` | none | User data in a `<bdi>`; Arabic or Hebrew text also gets its `lang` |

Shared forms live one level up, because more than one feature uses them:

| Component | Used by | Notes |
| --- | --- | --- |
| `EditSection`, `useSectionEditor` (`components/layouts/edit-section.tsx`) | Rules, Profile | A `Section` with its view, or its form with Save and Cancel; Edit hangs in the margin, under a `mark` for what the section needs. A failed save moves focus to the first invalid field. "Keep" instead of "Save" marks a draft that is not stored yet, with a secondary button |
| `SitePicker`, `MissingSite` (`components/site-picker.tsx`) | Onboarding, Sites | One checkbox per site, saved together |
| `AddResume` (`components/add-resume.tsx`) | Onboarding, CVs | One PDF with the job titles it is for |

Icons: Phosphor (`@phosphor-icons/react`), regular weight, only where they do a job (menu, settings, caret, remove, search, spinner, external link). `aria-hidden` when next to visible text.

## Logo

- The header draws `public/logo.svg` through `Logo`, whose path data is byte-identical to the file and filled with `currentColor`. It shows ink on paper in light and paper on ink in dark from one copy of the artwork. Never redraw, restyle, stretch or recolour it beyond `currentColor`.
- Accessible name "Shukatsu" (`role="img"`). Inside a link, the link takes that name.
- Size: 22 px tall, 18 px below 480 px, width from the 5620 by 1000 aspect ratio.
- Files in `public/`: `logo.svg` (ink), `logo-reversed.svg` (paper, for dark grounds outside the app), `mark.svg` (the bar and three rules), `favicon.svg` (16 px tile), `app-icon.svg` (64 px tile).
- From 1024 px a page may echo the mark: section labels hang right-aligned in the margin beside one 1 px vertical ink rule, and each section's horizontal rule stops a gap short of it.

## Do not

These are the patterns that make a screen look generated. The look removes them.

- Raw hex or palette classes in components; use roles.
- A second meaning colour: no blue links, no gold or amber accents, no brand gradient.
- Cards around every section, tinted boxes for notes, or shadows on anything, resting or hovered.
- Rounded pills for status, and badges with icons inside. Statuses are words; a stage tag is a square tag.
- Large or duotone icons in empty states, centred empty states, or a centred spinner for loading.
- A grey subtitle under every title. Page descriptions are ink text.
- Emojis as icons.
- Hover or press effects that move or resize anything, scale-on-press, or spring curves.
- Bold weight changes on the current nav item.
- Placeholder text as the only label, or errors shown by colour alone.

## Pre-delivery checklist

- [ ] Light and dark checked on `/dev/design-system` and on the real page
- [ ] Contrast measured, not assumed: text 4.5:1 or more in both themes, stage text on its tint 4.5:1 or more, field edges and focus ring 3:1 or more
- [ ] Visible focus on every interactive element, not hidden under the sticky header; logical tab order
- [ ] 375, 768, 1024 and 1440 px widths; no horizontal scroll; logo and nav do not move between screens
- [ ] Reduced motion respected; no interaction changes a box's size
- [ ] Seal used only for what went out or needs the user; links underlined
- [ ] Forms: visible labels, inline errors linked by `aria-describedby`, focused error alert, password managers and paste allowed
- [ ] Right-to-left data wrapped in `Bdi`
- [ ] A control that swaps itself for a form (Edit, Replace, No) hands focus to the form and back (`useFocusOnSwap`); an in-app move focuses the new page title
