# Stage 0 — Warm Community UI Design System Specification

## Overview

This document defines the target design language for the multi-stage UI revamp of **Attendees**. Every subsequent stage (`ui/stage-1-critical-fixes` → `ui/stage-2-design-system` → `ui/stage-3-layout-revamp` → `ui/stage-4-workflow-revamp`) implements against these tokens and ergonomics rules.

### Core Principles

1. **Warm Community, Not Cold Enterprise**: Warm stone neutrals (`#FAF8F5` light / `#1C1917` dark), Terracotta/Clay primary accents, and Deep Sage secondary tones create an approachable church/nonprofit feel without sacrificing data-grid clarity.
2. **Dual Device Priority**:
   - **Desktop-first** for admin & data-grid workflows (fluid full-width grids, keyboard-friendly controls, compact tabular density).
   - **Mobile-first** for roll-call / check-in and member self-service (`44×44px` minimum touch targets on coarse pointers, zero horizontal overflow down to `320px`).
3. **Bilingual Parity (CJK + Latin)**: Unified **Noto Sans TC / SC** typography across English and Traditional/Simplified Chinese with `font-variant-numeric: tabular-nums` for phone numbers, dates, and attendance counts.
4. **Full Light + Dark Mode with Print Safety**: Respects OS preference (`prefers-color-scheme`) via `<meta name="color-scheme" content="light dark">` + FOUC-free manual override (`localStorage`), synchronized across Bootstrap 5.3 (`data-bs-theme`), DevExtreme 23.2 (`dx.light.compact` / `dx.dark.compact`), and Django 4.2 Admin CSS variables. Print views (`directory_report`, `attendingmeet_report`, `attendingmeet_envelopes`, `@media print`) are always pinned to light paper.
5. **Stack Discipline**: Stay on **Bootstrap 5.3 (Sass-compiled)** + **Vue 3** + **DevExtreme 23.2** + **stock Django Admin CSS variables** — zero extra CSS framework or third-party Django Admin packages.

---

## Color Tokens (WCAG AA Verified)

All text/background pairs meet **≥ 4.5:1** contrast (WCAG 1.4.3), and interactive control borders meet **≥ 3:1** (WCAG 1.4.11). Status is never communicated by color alone (WCAG 1.4.1).

| Token | Light Mode (`#FAF8F5` canvas) | Dark Mode (`#1C1917` canvas) | Usage |
| --- | --- | --- | --- |
| `--ds-bg` | `#FAF8F5` | `#1C1917` | Page canvas |
| `--ds-surface` | `#FFFFFF` | `#262220` | Cards, inputs, modals, DataGrid cells |
| `--ds-surface-subtle` | `#F3EFEA` | `#302B28` | Sidebar, table headers, zebra rows |
| `--ds-surface-hover` | `#ECE6DF` | `#3A3430` | Hover states |
| `--ds-border` | `#E2DBD2` | `#443E39` | Subtle dividers & card borders |
| `--ds-border-strong` | `#C9BFB3` | `#5E564F` | Input borders (≥ 3:1) |
| `--ds-text` | `#1C1917` | `#F5F2ED` | Primary text |
| `--ds-text-muted` | `#57534E` | `#C2B9AE` | Secondary labels & helper text |
| `--ds-text-subtle` | `#78716C` | `#9E9489` | Placeholders & captions |
| `--ds-primary` | `#B84A2E` (5.1:1) | `#E07A5F` (6.1:1) | Primary actions, active indicators |
| `--ds-primary-hover` | `#9C3C23` | `#EA8F77` | Primary hover |
| `--ds-primary-soft` | `#FBECE7` | `#3D251E` | Active nav background, subtle badges |
| `--ds-secondary` | `#2F5E4E` (7.4:1) | `#6FA893` (6.8:1) | Secondary actions, Sage accents |
| `--ds-secondary-soft` | `#E6F0EC` | `#1F352D` | Secondary badges |
| `--ds-info` | `#1E5F74` (6.8:1) | `#70BDD4` (8.7:1) | Links & DataGrid links (replaces `#0dcaf0`) |
| `--ds-success` | `#2A6B4F` | `#6CC49B` | Present / verified / saved |
| `--ds-warning` | `#9A5B13` | `#E7B05C` | On leave / caution |
| `--ds-danger` | `#B42318` | `#F07167` | Absent / destructive actions |

---

## Typography

- **Font Family**: `"Noto Sans TC", "Noto Sans SC", "PingFang TC", "Microsoft JhengHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
- **Delivery**: Google Fonts (`Noto Sans TC` & `Noto Sans SC`, weights `400, 500, 600, 700`, `display=swap` for unicode-range chunking).
- **Rules**:
  - `h1, h2, h3 { text-wrap: balance; }`
  - `p, li { text-wrap: pretty; }`
  - DataGrid cells, phone numbers, dates, and stats use `font-variant-numeric: tabular-nums`.

---

## Spacing, Radii & Touch Targets

- **Base Grid**: 4px (`0.25rem`).
- **Radii**: Controls & inputs `8px` (`0.5rem`), cards & modals `12px` (`0.75rem`), status pills `999px`.
- **Touch Targets**: `24×24px` minimum on fine pointers (WCAG 2.5.8); `44×44px` minimum on `@media (pointer: coarse)` (WCAG 2.5.5).
- **Safe Areas**: Fixed mobile bottom nav pads with `env(safe-area-inset-bottom)` and sets `scroll-padding-bottom` on `html` (WCAG 2.4.11).

---

## Responsive & Ultrawide Layout Architecture

The shell adapts smoothly across four viewport tiers (inspired by modern church-management workflows such as ChurchTrac and ChurchCRM):

| Viewport Tier | Breakpoint | Layout Pattern |
| --- | --- | --- |
| **Mobile** | `< 768px` | Slide-out navigation drawer + fixed safe-area bottom nav (`Home`, `Roll Call`, `People`, `My Info`), stacked single-column forms, `44×44px` minimum touch targets, hidden DataGrid drag-group panel. |
| **Tablet** | `768px – 1199px` | Slide-out drawer + responsive 2-column forms, `44×44px` touch targets, DevExtreme `columnHidingEnabled` to prevent column crushing. |
| **Desktop** | `1200px – 1599px` | Collapsible left sidebar (`240px`, persisted in `localStorage`) + fluid full-width DataGrid canvas; centered readable max-width (`780–960px`) for forms and print configurators. |
| **Ultrawide** | `≥ 1600px` | **3-Pane Master–Detail workspace**: Left navigation sidebar (`240px`) + Center searchable list/DataGrid (flexible `1fr`) + Right docked detail inspector (`440px`, collapsible) so coworkers can browse the congregation or roll call in the center while viewing/editing an attendee's profile, family, and contacts on the right without page-hopping. |

---

## Multilingual Support (`EN` / `繁體中文` / `简体中文`)

Rather than hard-coding mixed bilingual strings in templates and Vue components, the revamp supports a user-facing language switcher (`EN | 繁 | 简`) in the topbar alongside the Light/Dark theme toggle:

- **Django Templates**: Leverage Django's built-in `LocaleMiddleware`, `{% translate %}` / `{% blocktranslate %}`, and `POST /i18n/setlang/` (`django.views.i18n.set_language`) with `LANGUAGES = [('en', 'English'), ('zh-hant', '繁體中文'), ('zh-hans', '简体中文')]`.
- **Vue 3 Components**: Expose Django's `JavaScriptCatalog` (`/jsi18n/`) so Vue components call `window.gettext(...)` / `ngettext(...)` from the same `.po`/`.mo` translation catalogs without duplicating strings.
- **Data Parity**: Member names, divisions, and notes continue to display both CJK and Latin scripts natively using the unified Noto Sans TC / SC font stack.

---

## Interactive Mockup & Visual Walkthrough

- **Live Clickable Mockup (Stage 0–4 preview):** https://htmlpreview.github.io/?https://github.com/vrwarp/attendees/blob/ui-revamp-screenshots/mockup/index.html — includes interactive toggles for **Light/Dark**, **Ultrawide 3-Pane / Desktop / Mobile**, and **English / 繁體中文 / 简体中文** before later-stage code is merged.

---

## Roadmap Branch Sequence

1. `ui/stage-0-design-spec` (off `main`) — This specification document & interactive design mockup.
2. `ui/stage-1-critical-fixes` (off `main`) — P0 horizontal overflow, contrast, markup fixes + Playwright visual regression baseline.
3. `ui/stage-2-design-system` (stacked on Stage 1) — Styling-only update: Bootstrap 5.3 + Sass tokens + Noto Sans TC/SC + Light/Dark mode + DevExtreme & Django Admin theming.
4. `ui/stage-3-layout-revamp` (stacked on Stage 2) — Conservative revamp: collapsible desktop sidebar, mobile drawer/bottom-nav, fluid DataGrids, semantic landmarks, 44px mobile touch targets, mobile Roll Call ergonomics.
5. `ui/stage-4-workflow-revamp` (stacked on Stage 3) — Ambitious revamp: role-aware Home dashboard, unified Attendee Hub, Ultrawide 3-pane master–detail, multilingual switcher (`EN / 繁 / 简`), and guided Print Configurators.
