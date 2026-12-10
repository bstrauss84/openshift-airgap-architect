# Design System — Living Document

Global design decisions for the OpenShift Airgap Architect frontend.
Update this doc whenever a new pattern is established or an existing one is revised.

---

## Product UI Contract

These contract rules govern UI structure and scope decisions:

- Keep a stable "hallway with doors" flow across scenarios. Hallway navigation stays consistent; door content is scenario-aware.
- Top-level door model remains: Identity and Access, Networking, Connectivity and Mirroring, Trust and Proxy, Platform Specifics, Hosts/Inventory, Review and Export.
- **The door model is scoped to the Install workflow** (owner decision, 2026-10-23). The standalone **Mirroring** workflow (landing card "Mirroring", `docs/MIRRORING_WORKFLOW.md`) is a separate hallway with its own navigation, state and version selections; it is not a door of the Install wizard and adds none. Its screens still use every pattern in this document.
- Default to a guided lane with curated fields; advanced lane is opt-in and curated.
- Prefer conditionally required fields with clear reason text when dependencies are enabled.
- Do not expand the wizard by exposing every YAML path directly as a form field.
- Stop and propose alternatives if a change conflicts with this contract.

---

## Color Palette & CSS Variables

All semantic colors are defined as CSS custom properties on `body` (light mode defaults) and overridden on `body[data-theme="dark"]`. **Never hardcode a semantic color** — use the variable.

| Variable | Light | Dark | Use |
|---|---|---|---|
| `--card-bg` | `#ffffff` | `#131e35` | Card / panel backgrounds |
| `--card-bg-subtle` | `#f9fafb` | `#1e293b` | Nested / inset backgrounds |
| `--border-color` | `#d1d5db` | `#374151` | All borders, dividers |
| `--text-subtle` | `#6b7280` | `#94a3b8` | Secondary / helper text |
| `--text-secondary` | `#666` | `#94a3b8` | Field helper text |
| `--code-bg` | `#f0f2f5` | `#0f172a` | Inline code, pre blocks |
| `--code-color` | `#1f2937` | `#e2e8f0` | Inline code text |
| `--color-danger` | `#c00` | `#f87171` | Danger text, error states |
| `--error-color` | `#d32f2f` | `#f87171` | Inline field-level errors |
| `--version-introduced-text` | `#0369a1` | `#38bdf8` | "New in 4.xx" annotations |
| `--border-subtle` | `#e5e7eb` | `#334155` | Quiet dividers inside a card (collapsible body divider) — v2.4.0 U5a |
| `--surface-raised` | `#f5f5f5` | `#1e293b` | A raised inset surface — v2.4.0 U5a |
| `--state-verified` / `--state-warning` / `--state-pending` / `--state-attested` | `#15803d` / `#b45309` / `#1d4ed8` / `#6d28d9` | `#4ade80` / `#fbbf24` / `#93c5fd` / `#c4b5fd` | Status words and badges (always with words, never colour alone) |
| `--accent-path` | `#2563eb` | `#60a5fa` | Route / path accent (Upgrade) |
| `--btn-focus-ring` | `#2563eb` | `#93c5fd` | Every keyboard focus ring (buttons, tabs, collapsible headers) |

Page background: light `#f5f6f8` / dark `#0b1120`.
Body text: light `#1f2937` / dark `#e2e8f0`.

**Muted text (`.subtle`) — WCAG AA (v2.3.0):** light `#5f6773`, dark `#9ca3af`. The previous single value
`#6b7280` measured 4.47:1 on the light page background and about 3.0:1 on dark cards. Every text colour must reach
4.5:1 (3:1 for 24px, or 18.66px bold) against its real background in both themes; check with
`scripts/contrast-audit.mjs`-style measurement in Chrome, not by eye. Do not dim text with `opacity` (it lowers
contrast silently; the Collapsible "Expand" label did this).

### Semantic colour rules (v2.4.0, owner decisions D-U5d-1 / D-U5d-2)

- **Replace hard-coded colours by role, never by search and replace.** The stylesheet still holds many literal
  colours (about 140 dark-theme literals in v2.4.0); a literal is moved to a token only when the token's meaning is the
  same (a card surface → `--card-bg`, a subtle inset → `--card-bg-subtle`, a quiet divider → `--border-subtle`, a focus
  ring → `--btn-focus-ring`). A literal with no matching role stays until it is touched for a reason.
- **Status, warning and destructive meanings never change** when restyling: amber stays a warning
  (`--state-warning`), red stays destructive (`--btn-danger-*`, `--color-danger`), green stays verified.
- Every undefined custom property is a defect: `frontend/tests/css-custom-properties-defined.test.js` fails on a
  `var(--x)` with no definition (v2.4.0 U5a removed 16).
- No new decorative treatments (gradients, accent bars, shadows) without an owner decision.

### Dark/light theme parity

Every new or modified form control, semantic helper, or annotation state must be verified in **both** light and dark mode. Verification covers:

- **Form controls** (`input`, `select`, `textarea`): default, focus, invalid (`.input-error`), disabled, placeholder/unselected, and selected states.
- **Native `<select>` elements**: Dark mode requires `color-scheme: dark` on the select and explicit `background`/`color` on `option` elements to prevent browser-default white-on-white rendering.
- **Semantic annotations** (e.g., `[data-version-annotation]`): Must use theme-aware custom properties (`--version-introduced-text`). When an annotation element also carries a helper class (`.field-helper`), the annotation selector must have **higher specificity** than the helper selector to avoid being overridden.
- **Specificity rule**: `.platform-specifics .field-control-stack .field-helper` has specificity (0,3,0). Any attribute-based override must include the same class chain plus the attribute selector for (0,4,0).

---

## Buttons

**One system, every workflow (v2.3.0, owner decision 2026-12-02).** Install, Mirroring, Upgrade, Tools, popovers and
dialogs use the same button semantics. Use the `Button` component (`src/components/Button.jsx`); it maps `variant` to
a class whose colours come only from the `--btn-*` tokens defined on `body` (light) and `body[data-theme="dark"]`
in `src/styles.css`.

| `variant` | Class | Meaning | Use for |
|---|---|---|---|
| `"primary"` | `.primary` | The one main action of a view, section or dialog — **filled blue** | Run, Save, Confirm, Next, Compute route |
| `"secondary"` (default) | `.ghost` | A real alternative action — **tinted blue surface + blue border** | Cancel, Close, Back, Browse, Copy, Open in…, Refresh |
| `"tertiary"` | `.tertiary` | A minor or inline action — **link style** (transparent, underlined blue text) | Details, Show more, Change, per-row actions in dense tables |
| `"destructive"` (alias `"danger"`) | `.danger` | Removes, stops or overwrites — **filled red** | Delete plan, Stop run, Remove |
| `.ghost.destructive` (class) | — | Secondary destructive — red outline on a light red tint | A destructive choice that is not the main action |

**Hierarchy rules**

1. At most one primary in a group of related actions. Do not make every button primary.
2. Secondary is never the colour of what it sits on. **Never set a variant's `background` per screen, per section or
   per theme** (no `transparent`, no `var(--card-bg)`, no `#fff`): that is exactly the regression the owner found in
   Upgrade navigation and the help popover's Close. Change the tokens if the system needs to change.
3. Close, Cancel, Back and navigation actions follow the same rules (normally secondary) — they do not acquire their
   parent's background.
4. Disabled buttons keep their shape and use the disabled tokens (or the primary/destructive disabled colours); they
   are never hidden by low contrast alone and always show `cursor: not-allowed`.
5. Raw `<button className="primary">` is allowed only inside shared components; elsewhere use `<Button>`.
   Non-action controls (tabs, steppers, selection cards, icon toggles) have their own documented styles and are not
   button variants.

**Tokens (light / dark)**

| Token | Light | Dark | Notes |
|---|---|---|---|
| `--btn-primary-bg` / `-hover` | `#2563eb` / `#1d4ed8` | same | white text 5.17:1 / 6.70:1 |
| `--btn-primary-disabled-bg` / `-fg` | `#bfdbfe` / `#1e3a8a` | `#1e3a8a` / `#93c5fd` | opacity 0.75 |
| `--btn-secondary-bg` / `-hover` | `#eaf2ff` / `#dbeafe` | `#1e3a8a` / `#1e40af` | never equal to `--card-bg`, `--card-bg-subtle` or the page background |
| `--btn-secondary-border` / `-hover` | `#2563eb` / `#1d4ed8` | `#60a5fa` / `#93c5fd` | ≥ 3:1 against every surface |
| `--btn-secondary-fg` | `#1e40af` | `#e0ecff` | ≥ 4.5:1 on normal and hover fills |
| `--btn-danger-bg` / `-hover` | `#dc2626` / `#b91c1c` | same | white text 4.83:1 (was `#ef4444`, 3.76:1) |
| `--btn-disabled-bg` / `-border` / `-fg` | `#f1f5f9` / `#cbd5e1` / `#64748b` | `#0f172a` / `#334155` / `#94a3b8` | secondary disabled |
| `--btn-tertiary-fg` / `-bg-hover` | `#1d4ed8` / `#eff6ff` | `#93c5fd` / `rgba(96,165,250,.14)` | |
| `--btn-focus-ring` | `#2563eb` | `#93c5fd` | `2px solid`, offset 2px, every variant |

**Required states for any new or changed button style:** normal, hover, active (pressed), `:focus-visible`,
disabled — in light **and** dark. `frontend/tests/button-system.test.jsx` resolves the tokens per theme and fails on
missing tokens, contrast below the thresholds above, a secondary fill equal to a surface colour, or a theme/workflow
rule that repaints the secondary fill.

**Motion.** Filled variants (primary, secondary, destructive) lift 1px with a slightly deeper shadow on hover —
only under `@media (hover: hover)`, so touch devices never keep a "stuck" lift — and press down 1px with an inset
shadow on `:active`. `prefers-reduced-motion: reduce` removes both movements (the reduced-motion block lists them).
Tertiary does not move.

- Buttons are **inline / auto-width** by default. They expand to full-width inside `flex-direction: column` containers (e.g., `.card-body`). Wrap in a `<div style={{ display: "flex", gap: 8 }}>` or the `.actions` class to keep them inline.
- **Size modifier `mini`** (`className="mini"`): one definition for primary, secondary and destructive
  (`padding: 4px 10px; font-size: 12px; min-height: 28px`); buttons in the same group use the same size, and widths
  follow the label. Never define `mini` for one variant only: `.danger.mini` once had no rule, so the Upgrade plan
  header showed a compact Rename beside a full-size red Delete. `tertiary` keeps its own link-style `mini`.
- **Destructive emphasis:** use filled `destructive` only when deleting/stopping IS the main action of that view or
  dialog (the confirm button of a delete dialog, Stop on a running job). A destructive action offered beside ordinary
  actions (a header's "Delete plan…") is `secondary` + `destructive` (red outline), at the same size as its
  neighbours; its confirmation dialog then carries the filled destructive button. The same applies to Mirroring's
  "Delete profile…" (v2.4.0, D-U5d-4); the confirmation and deletion behaviour are unchanged.
- Exception: `.app-header .ghost` sits on the header image and keeps its translucent dark treatment.

---

## Step footer — Back / Next (`StepFooter`, v2.4.0)

Every workflow ends its steps with the shared `components/StepFooter.jsx` (extracted from Upgrade in U3; Mirroring in
U4; Install in U5d-2, owner decision D-U5d-5). Layout: **Back** on the left, then a status line, optional extra actions
(`extra`), and **Next** on the right. The caller decides labels, handlers and whether Next is refused; the footer owns
presentation and focus.

- **Labels.** "Back" everywhere (never "Previous"); "Return to Landing Page" / "Return to Home" on a first step; Next
  names its destination: **"Next: \<step or tab\>"**. An action that does more than move keeps its own words: Install's
  "Confirm & Proceed" (opens the Blueprint lock), "Finish" (last step) and "Continue to Operations"; Install's extra
  "Back to Blueprint" on Run oc-mirror (and as Back on Operations while unlocked).
- **Refused Next.** Pass `next.refusedReason`: the button is `disabled`, the reason is written in the footer's status
  line (`role="status"`, `aria-live="polite"`, id `statusId`) and the button points at it with `aria-describedby`.
  Never a silently disabled Next. Reasons say what to do ("To continue, choose a platform and an architecture.",
  "Lock the Blueprint (Confirm & Proceed on Blueprint) before finishing."). Mirroring tabs have no prerequisites, so
  its Next is never refused.
- **Last step.** Next is omitted (Upgrade, Mirroring) or becomes the workflow's finishing action (Install "Finish").
- **Focus (DOC-232).** When Next is activated from the button and, after the move, Next is gone or refused, focus moves
  to Back; focus the user put elsewhere is never taken.
- **Narrow screens (≤ 600 px).** The status line takes its own row above the buttons; buttons wrap as whole buttons.
- **Behaviour is the caller's.** Adopting the footer never changes navigation, validation, step completion or
  confirmation logic (Install's handlers were moved over unchanged).

Tests: `upgrade-step-nav-focus`, `mirroring-step-footer`, `u5d-install-step-footer`.

## Selection cards (`.select-card`)

Selection cards are `<button type="button">` elements and MUST carry `aria-pressed={selected}` plus the visible cue `<span className="select-card-check" aria-hidden="true">✓ Selected</span>` (v2.2.0 M2, all call sites). A pressed card shows the check text and a heavier border, so selection never depends on colour alone; `:focus-visible` shows a focus ring. Use a grid such as `.mirroring-content-grid` (3 / 2 / 1 columns at the 900 px / 640 px breakpoints) for sets of combinable choices.

## Reduced motion

`@media (prefers-reduced-motion: reduce)` in `styles.css` applies app-wide: transitions and animations are effectively instant and hover lifts are removed. New animated components need no extra rule unless they animate by another mechanism (JavaScript, `requestAnimationFrame`), which must check `matchMedia("(prefers-reduced-motion: reduce)")` itself.

## Cards

```html
<section class="card">
  <div class="card-header">
    <h3 class="card-title">Title</h3>
    <div class="card-subtitle">Short subtitle text.</div>
  </div>
  <div class="card-body">
    <!-- content -->
  </div>
</section>
```

`.card-body` is `display: flex; flex-direction: column; gap: 12px`. Children expand to full width unless wrapped in a flex row.

## Headings by level (v2.4.0, owner decision D-U5d-3)

| Level | Element | Treatment |
|---|---|---|
| Step / view title | `h2` in `.step-header` | Unchanged |
| Card title | `h3.card-title` (`CardHeader`) | 1rem / 600, no accent bar |
| Major section heading inside a card | bare `h3` | The 4px accent bar (`border-left`) at 1.25rem — the only heading with a bar |
| Sub-section heading | `h4` (`.networking-group-title`, `.platform-specifics-subsection`, `.trust-section-title`) | 1rem, **no bar** |
| Dialog title / heading inside a dialog | `h3` in `.modal`, `.run-confirmation-modal`, `[role="dialog"]` | 1.125rem, **no bar** |

Do not add an accent bar to nested headings. Pinned by `frontend/tests/u5d-heading-levels.test.js`.

## Collapsible sections (`CollapsibleSection`) — flat headers (v2.4.0, owner decision D-U5d-1)

The header is a button on the card's own surface (`background: transparent`), like the Scenario summary bar: no band
of a different colour. Hover tints it with `--card-bg-subtle`; keyboard focus shows an inset `--btn-focus-ring`
(`outline-offset: -2px`, so the card's `overflow: hidden` cannot clip it); the body divider is `--border-subtle`. The
"Expand"/"Collapse" word and the chevron carry the state — never colour. Controlled mode (`expanded`, `onToggle`,
`bodyId`) is available when a parent must open it (Mirroring's readiness badge).

---

## Notes / Callouts

```html
<div class="note">         <!-- neutral info -->
<div class="note warning"> <!-- amber warning -->
<div class="note subtle">  <!-- low-emphasis text -->
```

All note variants use CSS variables and have corresponding dark mode styles — use class names, never hardcoded colors.

---

## Modals

Use `.modal-backdrop` + `.modal` for all overlay dialogs:

```jsx
<div className="modal-backdrop" role="dialog" aria-modal="true">
  <div className="modal">
    <h3>Title</h3>
    <p className="modal-copy subtle">Description.</p>
    <dl className="modal-summary">
      <dt>Label</dt><dd>Value</dd>
    </dl>
    <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
      <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button variant="primary" onClick={onConfirm}>Confirm</Button>
    </div>
  </div>
</div>
```

`.modal` has dark mode styles. Do not use inline background colors inside modals — rely on the class.

---

## Help and Info Popovers

**Keyboard access (v2.2.0 M2).** The help icon is in the tab order. Focus shows a short hint; Enter/Space opens a long-hint popover; Escape closes either. It was previously `tabIndex="-1"`, which made every field's help mouse-only.

All field help uses `FieldLabelWithInfo` (`src/components/FieldLabelWithInfo.jsx`). Short hints (≤180 chars) become a hover tooltip; longer hints become a click-triggered, persistent, scrollable popover. Both are portaled to `document.body` and positioned `fixed`.

### Viewport containment contract

A help panel must never be laid out past the usable viewport. Internal scrolling does not rescue a panel whose own box starts off-screen, so placement is computed from measured geometry, not from a fixed threshold:

1. Measure the trigger rect and the panel's **natural** (unconstrained) size — the panel is rendered hidden for one paint to do this.
2. Prefer placing above; flip below when the panel does not fit above.
3. When neither side fits at the desired height, anchor to the side with more room and bound the height to that space; when both sides are too cramped to be readable, clamp the panel against the whole viewport.
4. Clamp `top` and `left` to a viewport margin on every edge.
5. Apply the computed `max-height` so overflow scrolls **inside** the panel.
6. Recompute on resize, and on page scroll for persistent popovers (hover tooltips close instead).

The math lives in the pure helper `computePopoverPlacement` (`src/shared/popoverPlacement.js`) and is unit-tested independently of the DOM. Do not re-solve clipping with per-field CSS: fix it in the shared helper so every field benefits.

Keyboard and focus behaviour (Escape, Close button, click-outside) and light/dark parity must be preserved by any change to placement.

### Helper emphasis and Close (v2.3.0, owner-approved 2026-12-02)

`**bold**` structure words in every shared helper surface — the long-hint popover (`.field-help-popover-content`),
the short hover tooltip (`.field-tooltip-content`) and `TooltipInfo` (`.tooltip-info-content`) — use
`--help-emphasis` at weight 600: **`#92400e` in light** (7.09:1 on `#ffffff`) and **`#fcd34d` in dark** (11.51:1 on
`#131e35`). The token is scoped to those three panels; inline `.field-helper` text under fields keeps plain bold so
helper emphasis is not confused with warnings. The popover's **Close** is a secondary button (`--btn-secondary-*`),
never the actions bar's colour. Tests: `frontend/tests/help-popover-theme.test.jsx`.

---

## Pull Secret / Credential Fields

Always use the `SecretInput` component (`src/components/SecretInput.jsx`) for any field containing credentials or secrets. It provides:
- Masked by default (dots), show/hide toggle
- Drag-and-drop support
- File upload button
- Consistent label + helper text placement

```jsx
<SecretInput
  label="Red Hat pull secret"
  labelHint="Tooltip text shown via (i) icon."
  value={value}
  onChange={setValue}
  placeholder="Paste, drag and drop, or upload…"
  rows={4}
/>
```

**Never use a plain `<textarea>` for secrets.**

### Credential presentation boundaries (v2.4.0 U5c, owner-approved)

- **Mirroring and Upgrade** use `SourceCredentialField` (built on `SecretInput`). The value lives only in page memory
  (`mirroring/sourceCredentialSession.js`), scoped to the profile or plan; the field shows which registries a
  credential covers (names only, never values), where it was entered, Replace and Forget, and offers explicit
  "Use it here" reuse. A credential is never persisted and never borrowed from another workflow, even when a scan job
  is shared (`backend/test/cross-workflow-scan-sharing.test.js`).
- **Install** keeps its own `SecretInput` fields (Blueprint, Identity & Access, Operators). A read-only
  credential-source line on Operators names the source the next scan uses (this page, Blueprint with Retain,
  Identity & Access, the server's `REGISTRY_AUTH_FILE`, or none) and never shows a secret
  (`shared/installScanCredential.js`). `SourceCredentialField` is deliberately not imported into Install's eager bundle.
- The **mounted Red Hat pull secret** is offered only by Run oc-mirror and Mirroring's "mounted" option; an Install scan
  never uses it, and a mounted secret alone does not enable Install scanning.
- Display changes never change an authentication contract or a request body.

---

## Dividers

```html
<div class="divider" />
```

Light: `#e5e7eb`. Dark: `#374151`. Do not use `<hr>` or inline `border-top`.

---

## Advanced Options — Compact Grid Layout

For sections containing multiple short-value fields (dropdowns, small number inputs, short text inputs), use a 3-column grid to avoid wasting horizontal space:

```jsx
<div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px 16px", alignItems: "end" }}>
  <FieldLabelWithInfo label="Log level" hint="…">
    <select>…</select>
  </FieldLabelWithInfo>
  <FieldLabelWithInfo label="Parallel images" hint="…">
    <input type="number" … />
  </FieldLabelWithInfo>
  {/* … */}
</div>
```

Toggle/switch rows (OptionRow with Switch) span full width above the grid — do not put them inside the grid.

---

## Browse Directory Modal (inline)

The browse modal in RunOcMirrorStep uses inline styles with CSS variables:
- Background: `var(--card-bg)`
- Borders: `var(--border-color)`
- Subtle text: `var(--text-subtle)`
- Code paths: `var(--code-bg)` / `var(--code-color)`
- Navigation "↑ Up" button: use `className="ghost"` (NOT `"btn btn-ghost"` — that class does not exist)
- Action buttons: `<Button variant="ghost">Cancel</Button>` and `<Button variant="primary">Select</Button>`

---

## Server Folder Browser (`ServerFolderBrowser`) — Mirroring and Upgrade (v2.3.0)

Like a native picker, for folders on the server (inside its container when it runs in one):
- A **Go to folder** location bar opens any absolute path; the listed locations (data directory, `/tmp`, storage
  locations, mounted volumes, `/`) are **shortcuts only**, never an allow-list.
- Reading (browse, receive a transfer) works in any folder the server's user can read; system folders (`/etc`,
  `/proc`, `/usr`, `/root`, …) and the application's own folder are refused on the real path (links cannot escape).
- `requireWritable` (default `true`) is for choosing storage; pass `false` when the caller only reads (receiving).
- Install's Run oc-mirror Browse (`/api/fs/ls`) is still limited to the data directory and `/tmp` (owner choice
  pending).

## Sticky elements

Only the primary step row (and the Upgrade route strip right under it) may be sticky. A secondary tab-like choice
inside a step (for example the update method: web console, command line or without OSUS) is an ordinary control in the flow: reusing `.mirroring-tabs`
for it made it slide under the step row (v2.3.0 R05).

Mirroring's content tabs stick right under the sticky step header (`--mirroring-header-h`, published by the shell with
`shared/stickyOffset.js`, which rounds **down** so no sub-pixel line shows — DOC-233).

**Phones (≤ 600 px, v2.4.0 D-U5d-6):** the Mirroring and Upgrade step headers are not pinned (`position: static`,
`--mirroring-header-h: 0px`) and scroll away with the page; Mirroring's section tab row and Upgrade's steps row stay
pinned at the top, and the bottom Back / Next footer stays in view. Content is never hidden under pinned chrome.

### Section tab row on narrow screens (v2.4.0 D-U5d-6)

Mirroring's tab row (`.mirroring-tabs.is-overflow`, hook `useTabRowOverflow` in `mirroring/ProfileWorkspace.jsx`)
scrolls sideways when its tabs do not fit:

- a fade in the row's own background (`--mirroring-tabs-bg`) shows only on a side where more tabs are hidden
  (`has-more-start` / `has-more-end`); the fades are sticky overlays that take no space, never take clicks and do not
  animate under reduced motion;
- the selected tab is always kept fully visible and clear of the fades when the selection changes (click, ←/→,
  Home/End, or the footer); a tab too wide to clear both fades is centred and no fade covers it;
- horizontal scrolling only — the page never scrolls because a tab was selected; the tabs keep `role="tab"`,
  roving `tabIndex` and the arrow-key model.

Upgrade's steps row shares `.mirroring-tabs` but does not opt in. Pinned by
`frontend/tests/u5d-mirroring-phone-tabs.test.jsx` plus a real-browser check at 390, 320 and 1280 px.

## Responsive breakpoints

| Width | Use |
|---|---|
| ≤ 600 px | Phone: step headers scroll away, footer status line above its buttons, stacked headers |
| ≤ 640 px | Selection-card grids drop to one column |
| ≤ 900 px / ≥ 901 px | Two-column layouts stack (Mirroring profile list above the workspace; Upgrade Plans panel); sticky side panels only from 901 px |

Other widths in `styles.css` (480, 560, 720, 768, 800, 1024, 1100 px) are local adjustments to one component. Prefer
one of the three above for new work, and check light and dark at 390, 820 and 1280 px (and 320 px for anything that
scrolls sideways).

## Mirroring profile summary (v2.4.0 U5b, owner-accepted 2026-12-07)

An open profile starts with a **compact summary**: name, release and lock state (or catalog), content counts, a
readiness badge ("● N to fix") and the latest activity. The full status, readiness explanations with their "Go to"
links, the latest-activity line with Operations navigation and the management actions ("Change name or content",
"Delete profile…") are in **"Profile details & activity"** (a `CollapsibleSection`, collapsed by default, open/closed remembered
per profile while the page is open). The readiness badge only opens the details, brings the readiness list into view and
focuses it (visible focus ring, brief highlight without reduced motion). Normal, Upgrade-owned and received profiles
stay distinct. Presentation only: same data, actions and confirmations.

## Catalog scan status cards (`CatalogStatusCard`, v2.4.0 U5c)

Install, Mirroring and Upgrade show operator-catalog scans with one display-only component,
`components/CatalogStatusCard.jsx`, loaded through `components/LazyCatalogStatus.jsx` (its own small chunk, so no
eager bundle carries it). One card per catalog: name, a **text** badge (`.upgrade-badge[data-state]`) and an optional
detail line. States: Waiting to start, Scanning… N% (the only state with a percentage — the server's own job
progress, never simulated), Checking status…, Stopping…, Scanned (only when that catalog's operators are usable for the
selected minor), Finished, nothing loaded, Stopped, Failed, No longer on the server, Stop not confirmed, Not scanned.

Each workflow builds the cards with its own pure adapter (`shared/installCatalogScanStatus.js`,
`mirroring/catalogScanStatus.js`, `upgrade/routeCatalogScanStatus.js`); the card owns no polling, session, credential,
cancellation or navigation logic. Announcements of state changes are polite and never read percentages. Labels: "Scan
catalogs" / "Rescan catalogs" / "Scanning…"; Mirroring keeps "Stop scan", Upgrade "Stop scanning".

## Operations links and workflow ownership (v2.4.0 U5c-4)

A catalog card shows **"View job in Operations"** only where the destination actually lists that job
(`shared/operationsLink.js`): Install → Install Operations (every job the server still has); Mirroring and Upgrade →
Mirroring Operations (jobs tagged `workflow: "mirroring"` only; an Upgrade link keeps "Back to Upgrade plan").
Untagged route scans get no link. Constraints:

- A link is display only: it never changes who owns, can stop or can read a job, and carries no credential.
- Mirroring profiles never own Install or Upgrade operations; an Install-tagged job is never presented from Mirroring.
- Install Operations "Clear finished Install jobs…" removes only finished, unprotected jobs tagged `install`; jobs that
  profiles, transfers, recovery chains or plans reference are never deleted (`backend/src/jobRetention.js`).
- Scan jobs are shared between workflows (a second request attaches to the running job), so Stop cancels the job for
  every workflow watching it, and every workflow shows that outcome. A unified Operations view and detach-versus-cancel
  are future work, not a pattern to imitate locally.

## Bundle-size budget

`frontend/scripts/bundle-budget.json`, checked by `npm run check-size` (pre-push hook and CI):

| Budget | Limit |
|---|---|
| A — eager app JS + CSS | 1320 KB (1,351,680 bytes) |
| B — largest lazy chunk | 150 KB |
| D — largest workflow chunk (for example the Upgrade shell) | 280 KB |

Limits are not raised to make room. **Keep at least 50 KB of eager headroom** (owner, v2.4.0): new code that only one
step, workflow or dialog needs is loaded lazily (Platform Specifics field help, the catalog status card), and duplicate
code is removed before anything grows the eager bundle. v2.4.0 ends with about 114 KB of eager headroom.

## Help instead of permanent explanation panels

A paragraph that explains a rule ("Which button do I need?", "How to read a cell") belongs behind the help icon
(`FieldLabelWithInfo` with the structured hint template), next to what it explains — not as a permanent block.
The YAML drawer names its source once: a caller whose header already names it (a stage selector) passes no
`sourceLabel`.

## Run/Completion Flow — oc-mirror

When an oc-mirror job transitions to `completed`, `failed`, or `cancelled`, a `.modal-backdrop` completion modal is shown automatically (regardless of active tab). Content differs by outcome:

- **Completed:** summary (workflow, elapsed, archive dir), next-step instructions per mode
- **Failed/Cancelled:** error message from `job.message`, link to Operations logs

The "Include mirror output in export bundle" toggle has been removed — archive sizes (50–200 GB+) make browser-download export impractical. Users are directed to the archive directory in the completion modal.

---

## Links (dark mode)

| State | Dark color |
|---|---|
| default | `#93c5fd` |
| visited | `#a5b4fc` |
| hover | `#bfdbfe` |
| focus | outline `#60a5fa` |

---

## OptionRow Groups (workflow selection)

When logically related options should be visually grouped without a selectable header:

```jsx
<div>
  <div style={{
    borderLeft: isActive ? "3px solid #3b82f6" : "3px solid transparent",
    paddingLeft: 10, marginBottom: 6
  }}>
    <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>Group Label</div>
    <div style={{ fontSize: "0.8rem", color: "var(--text-subtle)", fontStyle: "italic" }}>Description.</div>
  </div>
  <div style={{ paddingLeft: 12 }}>
    {modes.map(m => <OptionRow key={m.value} …/>)}
  </div>
</div>
```

The left-border accent (`#3b82f6`) activates on the group containing the currently selected option.

---

## Paired-Field Layout (Platform Specifics)

Platform Specifics fields use a CSS Grid subgrid pattern that aligns labels, controls, and supporting content across paired columns.

### Base layout

`.platform-specifics .field-grid` uses `grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr))` with `align-items: stretch`, `column-gap: 1.25rem`, and `row-gap: 1.5rem`. Each grid item is a `.field-with-info-row` (from `FieldLabelWithInfo`) or a `.field-control-stack` (for multi-part controls like select + helper). The `stretch` alignment is safe because the 3-row subgrid isolates label (row 1), control (row 2), and support content (row 3) into independent row tracks — growth in the support row does not increase the control row height.

### Subgrid (3-row pattern)

Inside `@supports (grid-template-rows: subgrid)`:

- `.field-grid` switches to `grid-template-rows: auto auto auto` with `row-gap: 0`.
- Each field item spans 3 rows via `grid-row: span 3` and participates in `grid-template-rows: subgrid`.
  - **Row 1** — label
  - **Row 2** — control (input, select, etc.)
  - **Row 3** — supporting content (helper text, errors, warnings)
- `::after` pseudo-elements on each field item provide `min-height: 1.5rem` between-band spacing.
- When row 3 content exceeds 1.5rem, it grows dynamically and pushes following content down.

### Supporting content (`.field-control-support`)

Error messages, the `New in OpenShift X.Y` badge, helper text, and warnings live inside a `.field-control-support` wrapper in normal document flow (row 3 of the subgrid). **Never use absolute positioning** for supporting content — it prevents dynamic height expansion and causes overlaps with content below.

See **[Field Supporting-Content Contract (NORMATIVE)](#field-supporting-content-contract-normative--binds-every-new-field)** for the binding rules (R1–R5) and the test that enforces them. That section wins over any looser phrasing here.

### `.field-control-stack`

Groups a control with its supporting content. Inside the subgrid, it uses `display: grid; grid-row: span 3; grid-template-rows: subgrid` with `display: contents` on its inner `.field-with-info-row` to expose label/control to the parent grid.

### `label:has(> .field-with-info-row)`

Outer `<label>` wrappers use `display: contents` so the inner `.field-with-info-row` becomes the grid participant directly.

---

## Field Supporting-Content Contract (NORMATIVE — binds every new field)

> This section is normative and supersedes any looser phrasing elsewhere in this
> document. It binds **every newly added field**, and in particular every
> **version-gated** field, with no exceptions and no "as appropriate" latitude.
> It is enforced mechanically by `frontend/tests/field-support-structure.test.jsx`.
> If that test fails, the markup is wrong — not the test.

### The one shape

Supporting content means **all three** of these, not just errors:

1. the inline validation message (`.field-error`),
2. the `New in OpenShift X.Y` badge (`[data-version-annotation="introduced"]`),
3. helper / range / advisory text (`.field-helper`, `.note.warning`).

Every field that renders **any** supporting content uses exactly this shape:

```jsx
<div className="field-control-stack">            {/* THE grid cell — mandatory */}
  <FieldLabelWithInfo label="…" hint="…">        {/* row 1 label, row 2 control */}
    <input … />
  </FieldLabelWithInfo>
  <div className="field-control-support">        {/* row 3 — the ONLY support slot */}
    {showError && <span id="error-x" className="field-error" role="alert">{err}</span>}
    {annotation.isIntroduced && (
      <div className="field-helper" data-version-annotation="introduced">New in OpenShift {selectedMinor}</div>
    )}
    <div className="field-helper">optional range / hint text</div>
  </div>
</div>
```

### The five hard rules

| # | Rule | Why it exists |
|---|---|---|
| **R1** | `.field-control-support` MUST have `.field-control-stack` as its **direct parent**. `.field-with-info-row` on its own is permitted **only** when the field renders zero supporting content. | The old wording said "`.field-with-info-row` **or** `.field-control-stack` … as appropriate". That "or" is the loophole the 4.22 `provisioningNetworkGateway` field walked through: the author used `FieldLabelWithInfo` (allowed by the "or") and then bolted a support div onto it with no stack. |
| **R2** | A conditionally rendered field MUST be wrapped in the real `<div className="field-control-stack">`. **Never a React fragment.** `{cond ? (<>…</>) : null}` *looks* wrapped and is not — `<>` emits no DOM node, so each child becomes a separate `.field-grid` item. | Both 4.22 bare-metal defects were fragments. No previous revision of this document mentioned fragments at all. |
| **R3** | The `New in OpenShift X.Y` badge is **supporting content** and lives inside `.field-control-support`, like an error. It is never a sibling of the field, never a sibling of the grid, and never positioned with ad-hoc inline `style`. | The previous text described *when* to show the badge in detail and never once said *where in the DOM* it goes. That is the literal gap that produced the "blue label to the right of the field" defect. |
| **R4** | Band order inside `.field-control-support` is pinned: **validation message → version badge → helper/range text.** | Two "correct" reference fields previously shipped badge-before-error and the spec pinned nothing, so there was no order to copy. The message that tells the user they must act goes closest to the control they must act on. |
| **R5** | A version-gated field's `hint` MUST open with the provenance prefix, read from catalog metadata, never a literal: `hint={"Introduced in OpenShift " + fieldIntroducedIn(path, INSTALL_CONFIG) + ". …"}`. | Provenance was previously *permitted* ("hint copy that states provenance must read `introducedInMinor`") but never *required*, so the 4.22 field simply omitted it. |

### Why it breaks when you get it wrong

`.platform-specifics .field-grid` is
`grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr))`.
**Every direct child consumes one column.** A support div or error span that is a
direct child of the grid therefore renders *to the right of its own field* and
pushes every neighbouring control sideways. Under the subgrid branch only
`> .field-with-info-row` and `> .field-control-stack` are granted the
`grid-row: span 3` cell, so a stray element also desynchronises the
label/control/support bands of every following field in the row.

### Enforcement (this is the part that was missing)

Prose did not prevent this defect; the identical defect was fixed once for
vSphere "Server" and recurred on the next new field, because the guard added at
the time (`frontend/tests/vsphere-server-error-presentation.test.jsx`) was
hardcoded to one field.

`frontend/tests/field-support-structure.test.jsx` is the permanent, data-driven
replacement. It renders every modelled scenario × variant × supported minor with
all validation messages forced visible, and fails the build if **any** rendered
`.field-error`, `.field-control-support` or `[data-version-annotation]` is
outside the `.field-control-stack` → `.field-control-support` chain, or is a
direct child of a `.field-grid`. It also scans the source for fragment-wrapped
support content. It is keyed to **no field list**, so a field added for a future
minor is covered the moment it renders — no test edit required.

A defensive CSS rule in `styles.css` makes a stray support element span the full
row rather than steal a column. **It is a blast shield, not a licence**: markup
that relies on it still fails the structural test.

---

## Control Width — short enumerated choices

**Added in v2.1 Tranche 7C.4B.** A `<select>` with no width of its own fills its
grid column. Inside `.field-grid`, where every field already owns a column, that
made three-option dropdowns such as *Provisioning network* and *Provisioning
network IP family* span most of a card while displaying a value like `IPv4`.

Use the control-level primitive:

```jsx
<select className="control-enum" value={...} onChange={...}>
```

```css
.control-enum { width: 100%; max-width: 280px; box-sizing: border-box; }
```

`280px` is the same width as the existing `.field-dropdown select`, so enum
controls read identically whichever layout they are in. `width: 100%` keeps it
responsive — in a narrow column or viewport it shrinks rather than overflowing
the card.

**When to use it.** Short enumerated choices: mode, IP family, bond mode, IP
assignment, and anything else whose value is one of a handful of fixed labels.

**When NOT to use it.** Controls whose value is long and would be harmed by
truncation: identifiers, filesystem paths, URLs, catalog image references,
free-text names. These keep their wider or full-width treatment.

**Relationship to the wrapper classes.** `.field-short`, `.field-medium`,
`.field-dropdown` and `.field-standard` size the field WRAPPER and remain the
right choice outside a grid. `.control-enum` sizes the CONTROL, which is what is
needed when the grid supplies the wrapper. Do not apply both to the same field.

Nothing about the vertical contract changes: the label, control, validation
message, version badge and helper text all stay in the same field wrapper, in
the order fixed by the Field Supporting-Content Contract above.

### Placeholders are examples, and they can size the field

A placeholder shows an example of the expected format, prefixed `e.g.` (`e.g. registry.example.com:8443/ocp`). It
never states a value or a status ("Not set", "None"): an empty field already says that, and status text in a
placeholder reads like a saved value. `styles.css` "FIELD SIZING STRATEGY" sizes inputs by **placeholder content and
id** (`[placeholder*="example.com"]`, `[placeholder*="registry" i]`, `[id*="ip" i]`, …), so a long or keyword-laden
placeholder can impose `min-width: 320px` (overflowing a narrow card) or a 240px cap (clipping its text). A field
whose width matters gets an explicit class instead, as the Upgrade Mirror registry does
(`.upgrade-fields input.upgrade-registry-input`: `width: 100%; min-width: 0; max-width: 32rem`). Longer guidance
goes in the helper text under the field, not in the placeholder.

## Validation Lifecycle (Truth vs Presentation)

Validation truth and validation presentation are separate concerns.

### Validation truth

`validateStep(state, stepId)` computes errors and `fieldErrors` for gating Review, export, and step-completion flags. It runs on every state change and always reflects the current validity of every field.

### Presentation timing

Visible field-level error treatment (red borders, inline error text, `aria-invalid`) MUST NOT appear on first entry into a pristine step. **Resolved 2026-10-23 (X10, owner decision): the touched/blur/Proceed model in [Validation Presentation Model](#validation-presentation-model) governs.** An inline error becomes visible only when:

1. **Field-level interaction** — that field was blurred (touched) while invalid; or
2. **Attempted advance** — the user pressed Next/Proceed/Continue for the current step while it had errors (`highlightErrors`, or a component-local "attempted" flag).

**Needs review does not reveal inline errors.** `state.reviewFlags[stepId]` drives the sidebar indicator and step-level notices only. The earlier rule `showFieldErrors = highlightErrors || needsReview` is **withdrawn**: it turned whole steps red after an import or a version change, before the user had touched anything.

```jsx
// Validation truth: always computed.
const errors = validateStep(state, stepId).fieldErrors;
// Presentation: per field, after blur or an explicit Proceed.
const fieldErrorVisible = (name) => Boolean(errors[name]) && (highlightErrors || touchedFields[name]);
```

When the user corrects a field, its error presentation clears immediately (the underlying `fieldErrors` object updates reactively). No step computes the withdrawn `|| needsReview` form (verified in code, 2026-10-23); DOC-222 / A15 tracks steps that still lack per-field touched/blur tracking. New screens (Mirroring included) use the model above from the start.

### Error placement

Field-level errors belong in the support row (row 3) of the 3-row subgrid. Use the `.field-control-stack` + `.field-control-support` pattern:

```jsx
<div className="field-control-stack">
  <FieldLabelWithInfo label="..." hint="..." required>
    <input className={fieldErrorVisible("x") ? "input-error" : ""} />
  </FieldLabelWithInfo>
  <div className="field-control-support">
    {fieldErrorVisible("x") && (
      <span id="error-x" className="field-error" role="alert">{fieldErrors.x}</span>
    )}
  </div>
</div>
```

NEVER render an error span as a standalone grid child in `.field-grid` — it floats into the wrong column. NEVER wrap a conditionally rendered field in a React fragment (`<>…</>`): a fragment emits no DOM node, so the error span becomes a standalone grid child anyway. See **[Field Supporting-Content Contract (NORMATIVE)](#field-supporting-content-contract-normative--binds-every-new-field)**, rules R1–R4.

### Accessibility

Every visibly invalid control must have:

- `aria-invalid="true"` (gated on the same `fieldErrorVisible(...)` as its inline error)
- `aria-describedby` pointing to its error span's `id`

### Conditional requiredness

Fields that are required only under certain conditions (e.g., vSphere legacy fields when `placementMode === "legacy"`) follow the same lifecycle. The validator computes conditional errors; presentation is gated on `fieldErrorVisible(...)`, and `touchedFields` resets when a mode change reveals new fields (see Structural mode changes).

### Theme verification

Every form-control state (default, focus, invalid, disabled, placeholder/unselected, selected) and every semantic helper (errors, warnings, annotations) must be checked in both light and dark mode. Use CSS custom properties for theme-dependent colors; never hardcode hex values that only work in one theme.

---

## Version-Aware Parameter Fields

Fields whose visibility depends on the selected OpenShift minor version. These fields appear only when the user selects a version that includes them in the scenario catalog.

### Catalog-driven visibility

Each scenario has per-version catalogs at `frontend/src/data/catalogs/<version>/<scenario>.json`. A field is visible when its parameter appears in the catalog for the user's selected version with `supportStatus: "supported-ui"`. Catalog entries also carry `minVersion` and `maxVersion` for version-range gating. Use `getCatalogForScenario(scenarioId, version)` from `frontend/src/catalogPaths.js` to load the parameter array.

### Version authority

Two distinct concepts govern version-aware fields:

**Product support policy:** `SUPPORTED_MINORS` from `frontend/src/shared/versionPolicy.js` defines which OpenShift minors the application currently supports (currently `["4.20", "4.21", "4.22"]`). This is not the user's selected version — it is the set of versions the tool can serve. Treat the module as authoritative and this sentence as a convenience: the list is cumulative and moves when a minor is onboarded.

**Canonical selected-version state:** `state.version.selectedMinor`, `state.version.selectedPatch`, and `state.version.locked` are the authoritative representation of the user's chosen version. `state.release` is backward-compatibility only and is never authoritative over the complete `state.version` object. Stale `selectedMinor` was the root cause of the visibility defect repaired in `310c0c8`.

All version parsing and comparison must use `shared/versionUtils.js`, `shared/catalogVersion.js`, or `shared/versionHelpers.js` — no ad hoc parsers.

### Version helper text rules

When a field appears only in newer versions, display a helper note indicating the version context. Use `FieldLabelWithInfo` `hint` for tooltip explanations. Error and helper text coexist inside `.field-control-support`; they are not mutually exclusive.

### Introduced-version annotations: provenance vs contextual badge

Three concepts are separate and must not be conflated. `getFieldAnnotationInfo` in `frontend/src/catalogFieldMeta.js` is the single source for all three:

| Concept | Source | Changes when the user re-targets? |
|---|---|---|
| Support visibility | `supportStatus` + `minVersion`/`maxVersion` (`isParamVisibleForVersion`) | yes |
| Historical provenance | `introducedInMinor` — the minor the field first appeared in | **no** |
| Contextual presentation | `isIntroduced` — `introducedInMinor === lockedTargetMinor` | yes |

The visible `New in OpenShift X.Y` badge is contextual, not provenance. A field introduced in 4.21 is badged only while 4.21 is the locked target; once the locked target moves past 4.21 the badge disappears, and a field introduced in that later minor receives it instead. Fields introduced in the baseline minor are never badged — everything is new at the baseline, so the badge would carry no information.

The rule is data-driven and contains no hardcoded minor, so onboarding a later supported minor requires no change here. Hint/tooltip copy that states provenance ("Introduced in OpenShift X.Y.") must read `introducedInMinor`, never the locked target minor — otherwise the hint silently misreports history as the target changes.

**Provenance in the hint is REQUIRED, not optional (R5).** Every version-gated field's `hint` opens with
`"Introduced in OpenShift " + fieldIntroducedIn(path, INSTALL_CONFIG) + ". …"`.
The previous phrasing only constrained hints that *chose* to state provenance, so a new field could legitimately omit it — and the 4.22 `provisioningNetworkGateway` hint did exactly that. The value always comes from catalog metadata; a literal minor in hint copy is a defect even when it currently reads correctly.

**The badge's DOM position is governed by R3**, not by this section. This section says *when* to badge; [Field Supporting-Content Contract (NORMATIVE)](#field-supporting-content-contract-normative--binds-every-new-field) says *where* the badge goes. Both apply.

### Visibility test contract

Every version-gated UI field must have an entry in `VERSION_GATED_UI_FIELD_REGISTRY` (in `frontend/tests/version-gated-field-boundary.test.jsx`) with:

- `scenario` — catalog scenario ID (e.g., `"aws-govcloud-ipi"`)
- `path` — catalog parameter path (e.g., `"controlPlane.platform.aws.rootVolume.throughput"`)
- `platform` — display platform name (e.g., `"AWS GovCloud"`)
- `method` — install method (e.g., `"IPI"`)
- `introductionMinor` — the minor version that introduced this field (e.g., `"4.21"`)
- `controlQuery` — regex matching the field's label text
- `owningStep` — the step component that renders this field
- `supportContentQuery` (optional) — regex matching expected support content

Bidirectional catalog cross-checks enforce:

1. Every catalog entry with `supportStatus: "supported-ui"` and `minVersion` above the baseline supported minor has a registry entry.
2. Every registry entry has a matching catalog parameter with `supportStatus: "supported-ui"`.

### State retention

When a field becomes inapplicable because of a version or scenario change, preserve its state unless that field's established state-transition contract explicitly requires clearing. Hidden retained state must never leak into inapplicable generated output. Returning to an applicable state restores the retained value when retention is the defined behavior. For the currently implemented AWS throughput and Azure shared-key fields, retention is expected.

### Operator selections across a minor change: intent vs active selection

Operator state carries three separable things. Conflating them is what makes a cross-minor transition look stale:

| Concept | Where it lives | Survives a minor change? |
|---|---|---|
| **Intent** — packages and quick picks the user asked for | `operators.selected[].name` / `.sources`, `operators.pendingScenarios` | yes |
| **Resolved metadata** — catalog image, default channel, scan results for one minor | `operators.selected[].catalogImage` / `.defaultChannel`, `operators.catalogs`, `.version`, `.scanJobs` | no |
| **Active selection** — what the UI presents as currently selected | `operators.scenarios`, resolved `selected` entries | no, until reconciled |

On a confirmed change of locked target minor (`computeOperatorMinorInvalidation` in `frontend/src/shared/operatorMinorReconciliation.js`):

- resolved metadata, catalogs, scan identity and cache are cleared, and `operators.stale` is set;
- `operators.scenarios` is emptied — a quick pick chosen under the previous minor must **not** render with the active `.selected` treatment;
- that intent moves to `operators.pendingScenarios` and renders with the distinct `.scenario-pick.pending` treatment;
- the Operators step is flagged `reviewFlags.operators` until reconciled.

After catalogs for the locked minor arrive, `reconcileOperatorsForMinor` re-resolves intent: packages still available regain their metadata and their quick pick returns to active; packages that no longer exist stay unresolved, keep their quick pick pending, and are surfaced as an explicit conflict. Unresolved entries are omitted from generated output.

Generator safety is independent and must remain: `buildImageSetConfig` drops any operator whose catalog tag does not match the current minor. Never rely on that guard as a substitute for correct UI state — safe output with stale presentation is still a defect.

#### Active-selection representations must agree

"Currently selected" is rendered in three places, and all three derive from the same reconciled canonical state:

| Representation | Source |
|---|---|
| Quick Pick active styling | `operators.scenarios` |
| Selected Operators section | resolved entries in `operators.selected` |
| Generated ImageSet | `operators.selected` entries carrying a current-minor `catalogImage` + `defaultChannel` |

Rules:

- Any operator that contributes to generated output **must** be visible in the Selected Operators section. The converse also holds — unresolved intent is shown as a conflict, never as an active selection, and is never fabricated into output.
- No view may require an artificial unselect/reselect cycle to resynchronise. If toggling a selection "fixes" a display, that is the bug.
- **Do not measure layout inside a `useMemo`.** Refs are not reactive and are null on first render, so a memo that reads `ref.current` but depends on an unrelated value (e.g. `selected.length`) silently caches a first-render measurement. Because reconciliation replaces selected entries while keeping the count identical, such a memo never re-runs and can collapse a populated section to `max-height: 0`. Measure in a layout effect (ResizeObserver, with a `window.resize` fallback) into state, and floor any derived row/height count at one row whenever a selection exists.

### Field layout contract

Version-gated fields participate in the same paired-field layout as all other Platform Specifics fields, and are bound by **[Field Supporting-Content Contract (NORMATIVE)](#field-supporting-content-contract-normative--binds-every-new-field)**. Restated here in binding form — note that the earlier "`.field-with-info-row` **or** `.field-control-stack` … as appropriate" wording is **withdrawn**; it was the loophole that produced the 4.22 gateway defect:

- Use `.field-control-stack` whenever the field renders **any** supporting content (inline error, `New in OpenShift X.Y` badge, helper text). `.field-with-info-row` alone is allowed **only** for a field with no supporting content at all. *(R1)*
- Wrap a conditionally rendered field in a real `<div className="field-control-stack">`, never a React fragment. *(R2)*
- Never appear as a direct child of `.field-grid` without that wrapper — a direct child consumes its own column and pushes neighbouring fields sideways.
- Place all supporting content inside `.field-control-support`, in the pinned order validation message → version badge → helper text. *(R3, R4)*
- Open the `hint` with `"Introduced in OpenShift " + fieldIntroducedIn(path, INSTALL_CONFIG)`, read from catalog metadata, never a hardcoded minor. *(R5)*
- Not introduce layout shifts when toggling visibility.

Enforced by `frontend/tests/field-support-structure.test.jsx`, which is data-driven over scenarios and minors rather than over a field list.

### Responsive verification

Version-gated fields must follow the same responsive rules as other fields: graceful column reduction at narrower viewports, readable widths maintained, labels and inputs aligned. Test at desktop (1920px+), laptop (1366px), tablet (768px), and mobile (375px).

---

## Validation Presentation Model

Three independent concepts govern when inline field errors are visible:

| Concept | What it controls | How it's set |
|---|---|---|
| **Validation truth** | Always computed; determines step completeness. | `validateStep()` runs on every render. |
| **Needs-review state** | Sidebar indicator that a step requires attention after version change or import. | `state.reviewFlags[stepId]` set by version transitions and import. |
| **Inline error visibility** | Whether a specific field's error message is rendered. | `fieldErrorVisible(fieldName)` in each step component. |

### Inline error visibility rules

An inline field error becomes visible when:
- the field is **touched/blurred** while invalid (`touchedFields[fieldName]`); or
- the user clicks **Next/Proceed** for the current step (`highlightErrors`).

An inline field error does **NOT** become visible merely because:
- the user navigated to the step for the first time;
- the step has a Needs-review flag (`reviewFlags`);
- the user switches a placement/mode radio and reveals new required dependent fields.

### Structural mode changes

When a mode toggle (e.g., FD ↔ legacy) reveals new required fields, those fields begin **visually pristine**. The step's `touchedFields` state is reset on mode change. The user must interact with the new fields or click Next for errors to appear.

### `highlightErrors` lifecycle

- Set to `true` only by explicit `attemptNavigate` / `proceed` attempts.
- Cleared to `false` when the active step changes (user navigates away).
- Not set by step entry, `needsReview`, or state changes.

### Field error layout

Every inline error MUST be inside the same `field-control-stack` as its control, and MUST be the first item in `.field-control-support` (above the version badge and helper text — see R4):

```
<div className="field-control-stack">
  <FieldLabelWithInfo ...>
    <input/select/textarea />
  </FieldLabelWithInfo>
  <div className="field-control-support">
    {error && <span className="field-error" role="alert">...</span>}
    {isIntroduced && <div className="field-helper" data-version-annotation="introduced">New in OpenShift {selectedMinor}</div>}
    {helper && <div className="field-helper">...</div>}
  </div>
</div>
```

Errors must NEVER be free-standing siblings in `.field-grid`, and a React fragment does not count as a wrapper. The `field-control-stack` wrapper ensures the error appears directly beneath its own control regardless of grid column layout. Full binding rules: **[Field Supporting-Content Contract (NORMATIVE)](#field-supporting-content-contract-normative--binds-every-new-field)**.

### Error color tokens

- Field errors: `var(--error-color)` — semantic red/coral.
- Version annotations: `var(--version-introduced-text)` — semantic cyan/blue.
- Helper text: `var(--text-secondary)` — subdued.

All three are theme-aware (light + dark mode).
