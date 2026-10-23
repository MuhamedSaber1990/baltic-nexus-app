# Baltic Nexus design system

All styling lives in `src/app/globals.css`. There is no CSS framework: pages use a small set of global classes, and every colour, radius and shadow comes from a CSS variable (a token) defined at the top of that file. This page lists the tokens and the shared classes, and the rules for adding new UI.

## Rules

1. **No raw colours outside the token block.** Use a token, or add a new token to the light and the dark set. A hex value in a rule or a component breaks dark mode.
2. **Use the semantic token, not the brand one.** Text that must stay readable uses `--ink`, `--text-2` or `--muted`; filled brand buttons use `--accent-bg`; brand-coloured text and links use `--green`.
3. **Text contrast is at least 4.5:1** against the surface it sits on (3:1 for text 24 px and larger, or 19 px bold). Check both themes.
4. **Reuse a class before writing a new one.** Look in the component table below first.
5. **Inline styles only for one-off layout** (a single margin or width). Repeated inline styles become a class.

## Colour tokens

| Token | Use |
| --- | --- |
| `--bg` | Page background |
| `--surface` | Cards, panels, inputs |
| `--surface-raised` | Header, sidebar, table heads |
| `--surface-sunken` | Side boxes and wells inside a card |
| `--surface-muted` | Tracks, tag backgrounds, segmented controls |
| `--surface-hover` | Hover background of secondary buttons |
| `--line`, `--line-soft` | Borders and dividers |
| `--line-strong`, `--line-hover` | Input and button borders; hover border of cards |
| `--ink` | Main text |
| `--heading` | Large headings and key figures |
| `--text-2` | Secondary text that must stay easy to read (nav items, lists) |
| `--muted` | Captions, labels, metadata |
| `--green`, `--green-2` | Brand text, links, icons, borders |
| `--accent-bg`, `--accent-bg-hover` | Filled brand buttons and marks |
| `--on-accent` | Text on `--accent-bg` and on the dark band |
| `--accent-soft`, `--accent-soft-strong`, `--accent-surface` | Selected and highlighted states |
| `--olive`, `--lime`, `--sand`, `--amber*`, `--orange` | Secondary brand colours |
| `--ok-*`, `--warn-*`, `--info-*`, `--bad-*`, `--mute-*` | Status badges and notices, as `-bg` / `-fg` pairs |
| `--tier-*` | Trust tier badges |
| `--forest`, `--forest-deep`, `--on-dark*` | The dark band (home trust section, banners, toast). It stays dark in both themes |

Shadows: `--shadow-sm`, `--shadow-card`, `--shadow`, `--shadow-lg`, built on `--shadow-rgb`. The backdrop of a dialog is `--overlay`. Focus: `--focus-ring` (around inputs) and `--focus-outline` (keyboard focus on everything else).

## Dark mode

The dark theme redefines the same tokens, so a page built only from tokens works in both themes without extra CSS. The site follows the system setting until the person uses the sun/moon button in the header. The choice is kept in the browser (`localStorage`, key `bn_theme`) and applied by a small script in `layout.tsx` before the first paint, so the page never flashes the wrong theme. The tokens are set on `:root` under `@media (prefers-color-scheme: dark)` and on `:root[data-theme="dark"]`. When you add a token, add its dark value in both places.

Things that stay the same in both themes: the dark band (`--forest*`, `--on-dark*`), white text on filled buttons (`--on-accent`) and the QR ticket, which keeps its white background so scanners can read it.

## Shape, space and type

| Scale | Tokens |
| --- | --- |
| Radius | `--radius-xs` 6, `--radius-sm` 8, `--radius` 10, `--radius-lg` 12, `--radius-xl` 16, `--radius-2xl` 22, `--radius-pill` |
| Space | `--space-1` 4 to `--space-8` 64 (4, 8, 12, 16, 24, 32, 48, 64) |
| Text | `--text-2xs` 10 to `--text-3xl` 32 (10, 11, 12, 13, 15, 17, 19, 24, 32) |

Fonts: `--font-body` (DM Sans) for text, `--font-head` (Manrope) for headings, `--font-mono` (DM Mono) for labels, dates and figures. Body text is 15 px with 1.5 line height. Keep running text at 13 px or larger; 10 to 12 px is for labels and badges only.

## Shared classes

| Need | Class |
| --- | --- |
| Page title block | `PageHead` component (`.pagehead`, `.eyebrow`, `.sub`) |
| Card or panel | `.panel` (padded box), `.card` (event row), `.sidebox` (well in a side column) |
| Layout | `.stack`, `.row`, `.between`, `.grid2`, `.split`, `.cols2`, `.cols3`, `.formgrid` |
| Buttons | `.btn`, `.btn.secondary`, `.btn.danger`, `.btn.small`, `.btn.big`, `.textbtn` |
| Form field | `Field` component wrapping `.field`; `.formlabel` |
| Chips and choices | `.chip` / `.chip.on`, `.check`, `.choice` |
| Status | `Status` component (`.badge.ok`, `.warn`, `.info`, `.bad`) |
| Tags | `.tags`, `.tag`, `.tag.place` |
| Tables | `.tablewrap` around `table.table`; add `stackable` and a `data-label` on each cell after the first to show rows as cards on phones |
| Lists | `.list` with `.listrow` |
| Empty, loading, error | `Empty`, `Loading`, `ErrorBox` components |
| Spacing and link helpers | `.m0` (no margin), `.linkreset` (a link that looks like its text) |
| Notices | `.notice`, `.notice.warn`, `.notice.bad` |
| Figures | `.metrics` with `.metric` (number in `strong`, label in `span`) |
| Icons | `Icon` component (`src/components/icon.tsx`): 24 px grid, 1.7 stroke, hidden from screen readers unless given a `label` |

## Loading data

Load page data with `useApi`. Show `Loading` while it loads, `ErrorBox` with its `error` when it fails, and `Empty` when the list is empty, so a failed load never looks like an empty page. When a load fails because of the server or the network, `useApi` also shows a toast for the whole app.

## Breakpoints

The layout is desktop-first. The main breakpoints are 900 px (sidebar becomes a scrolling strip, header tabs wrap to their own row) and 600 px (cards and forms go to one column). Check every new page at 390 px wide: nothing may scroll sideways except tables and the timetable, which sit in scroll containers.
