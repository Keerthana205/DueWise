# DueWise design spec

Source of truth for the frontend. Reference screens are in `design-reference/DueWise-UI-v2.pdf`. Rebuild as plain HTML, CSS and vanilla JavaScript with zero frameworks or build steps.

## Look

Flat, calm, high-contrast teal, warm amber and off-white surfaces. No drop shadows and no gradients. Separation comes from 1px `line` borders and solid colour blocks. Thin (1px) concentric circles at 12% `#F3F5F2` opacity appear in **three places only**: sidebar bottom-left, sign-in right panel, and the `"Do first"` card.

## Tokens

| Token | Value | Use |
| --- | --- | --- |
| bg | `#E7ECE8` | page background |
| surface | `#F3F5F2` | cards, inputs, rows |
| teal | `#1E3A32` | sidebar, hero panels, headings, primary buttons |
| amber | `#B7D98B` | accent: Track word, plus circle, today date chip, countdown card, Save button, active filter count, usage fill, `"High"` priority border |
| red | `#A63A2B` | overdue items, errors, and low-confidence cards only |
| red-tint | `#F6E8E5` | low-confidence note and delete-confirmation background |
| ink | `#14252B` | main text |
| muted | `#3F5156` | secondary text |
| line | `#D6DBD7` | 1px card/row borders, section rule lines |
| border-strong | `#8B9A95` | 1px input, select, and textarea borders |
| chip | `#E6EBE7` | date chip background, relative-time pills, category tags, review inputs, status banners |
| skeleton | `#D3D9D5` | loading bars |
| on-teal | `#F3F5F2` | primary text on teal (78% opacity for secondary text) |

Font: Self-hosted variable `Switzer` (`frontend/fonts/Switzer-Variable.woff2`, ITF Free Font License `frontend/fonts/FFL.txt`), declared with `font-weight: 100 900`. Use `font-variant-numeric: tabular-nums` on dates, times, counts and countdowns. Minimum font size is `12px` everywhere; row meta and right-rail text are at least `13px`.

- **Page title (`h1`)**: 58px desktop, 44px mobile, weight 800, letter-spacing `-0.03em`, colour `teal`.
- **Body**: 15px, line-height 1.45.
- **Radii**: cards `14px`–`20px`, inputs `10px`, buttons and filter pills `999px`, sidebar nav items `12px`.

## Components & Behaviour

- **Categories**: `Student`, `Work`, `Subscription` (singular tag, `"Subscriptions"` desktop filter pill, `"Subs"` mobile filter pill), and `Other` (filter pill & tag on both desktop and mobile).
- **Priority**: `"High"` pill (amber outline, teal text) shown in row meta only for `priority: high`; editable in Add manually & Edit; passed through unchanged in Review.
- **Banners**: Dismissible `role="status"` banner (`chip` bg, `1px line` border, `14px` radius; `red` border for errors) for save/duplicate confirmation and `.ics` export feedback.
- **Edit & Delete**: Edit navigates to `#/edit/<id>` (reusing the Add manually card with auto-growing Title textarea, Date, Time, Category, Priority, Notes). Delete uses an inline `"Delete this deadline?"` confirmation inside the row (`Delete` / `Keep`).
- **Show completed**: When on, adds a `"Completed"` group below `Later` (filled teal circle with check icon; `"Nothing completed yet"` when empty). Rings and `"Next due"` ignore completed items.
- **Right rail (Deadlines)**: `"Next due"` (`"Next upcoming"`, live `HH:MM:SS` or `Xd Yh`, or `"Due today"`/`"Tomorrow"`/`"in N days"` for all-day), `"Do first"` (`"AI suggestion"`, `"Get my priorities"` button with `"Uses 1 of your daily AI requests."`), and `"Export .ics"` (`"Exporting..."` while running).
- **Relative-time rules (`Asia/Kolkata`)**: Passed today -> `"N min overdue"` (< 60m) or `"N h overdue"` (`"N min late"` / `"N h late"` on mobile). Earlier calendar date -> `"1 day overdue"` / `"N days overdue"` (`"1 day late"` / `"N days late"` on mobile). Upcoming today -> `"in N min"` / `"in H h M min"` or `"today"` (all-day). Tomorrow -> `"in 1 day"` desktop / `"tomorrow"` mobile. Later -> `"in N days"`. Year included on dates when year differs from current year.
- **Usage meter**: Sidebar `"AI requests today"` box (`X of 30 used` + amber `<progress>` bar); mobile usage line on Add from text and Settings.

## Security & Accessibility

- Render all user and AI text with `textContent` only (zero `innerHTML`, `insertAdjacentHTML`, `style="..."`, or `document.write`).
- Keep auth token in `sessionStorage`; keep strict CSP in `index.html`.
- Visible 2px amber focus outlines with 2px offset, `<label>` on every input, `aria-pressed` on filter pills and switches, `aria-live` on loading/error panels, and `prefers-reduced-motion` guard.
