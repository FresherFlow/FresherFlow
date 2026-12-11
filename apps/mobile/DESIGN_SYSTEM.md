# FresherFlow Mobile — Design System

This document is the single source of truth for all UI tokens, spacing, typography, colors, and component patterns in the mobile app. All agents and contributors must reference this before building or editing any UI.

---

## Table of Contents

1. [Overview](#overview)
2. [Color System](#color-system)
3. [Spacing System](#spacing-system)
4. [Roundness System](#roundness-system)
5. [Elevation System](#elevation-system)
6. [Typography System](#typography-system)
7. [Usage Guidelines](#usage-guidelines)

---

## Overview

All design tokens live in a single file:

- **Theme**: [`src/theme/index.ts`](src/theme/index.ts)

Access all tokens via the `theme` export:

```tsx
import { theme } from '@/theme';

<View style={{ backgroundColor: theme.colors.background, padding: theme.spacing.md }} />
```

Use the `alpha()` utility for opacity variants:

```tsx
import { alpha } from '@/theme';

alpha(theme.colors.primary, 0.5) // 'rgba(245, 247, 248, 0.5)'
```

---

## Color System

Base: dark mode only. Background is near-black `#020404`. Primary text is off-white `#F5F7F8`.

### Core Colors

| Token | Value | Use Case |
|---|---|---|
| `colors.primary` | `#F5F7F8` | Primary text, icons, active states |
| `colors.secondary` | `#FF6B6B` | Destructive actions, alerts, badges |
| `colors.background` | `#020404` | Screen backgrounds |
| `colors.surface` | `rgba(245,247,248,0.05)` | Cards, list items, input backgrounds |
| `colors.surfaceMuted` | `rgba(245,247,248,0.03)` | Subtle section backgrounds |
| `colors.accent` | `#F5F7F8` | Highlights, selected states |
| `colors.text` | `#F5F7F8` | Primary body text |
| `colors.textMuted` | `rgba(245,247,248,0.7)` | Secondary labels, placeholders |
| `colors.border` | `rgba(245,247,248,0.12)` | Dividers, input borders |
| `colors.muted` | `rgba(245,247,248,0.38)` | Disabled states, ghost text |
| `colors.overlay` | `rgba(2,4,4,0.7)` | Modal backdrops |
| `colors.backgroundDeep` | `#0A0A0B` | Redesign ladder base (dark) — new chrome/sheet backgrounds |
| `colors.surfaceSolid` | `#111113` | Redesign ladder surface (dark) — cards on `backgroundDeep` |
| `colors.surfaceElevated` | `#1C1C1E` | Redesign ladder elevated (dark, static export) — sheets, floating nav, popovers |
| `colors.elevated` | `#1C1C1E` dark / `#FFFFFF` light | Runtime ladder elevated (`currentTheme`, both `ThemeContext` palettes + AMOLED dark) — preferred runtime key |
| `colors.borderHairline` | `rgba(255,255,255,0.08)` dark / `rgba(0,0,0,0.08)` light | Redesign ladder hairline border — nav/sheet edges; runtime in both palettes, static dark value above |

Legacy `background`/`surface`/`border` keep their existing values above so current screens do not shift; new chrome (TopBar/FloatingNav) consumes the ladder tokens. Plan-interface name mapping: `background` = legacy `background` (unchanged), `surface` = legacy `surface` (unchanged) plus opaque `surfaceSolid`, `elevated`/`borderHairline` as above. `backgroundDeep`/`surfaceSolid` are static-export (dark) only for now; `elevated`/`borderHairline` exist at runtime in both palettes. Caution: the light palette is cast `as unknown as ThemeColors`, so a missing light key is not caught by typecheck.

### Semantic Colors

| Token | Value | Use Case |
|---|---|---|
| `colors.error` | `#CF6679` | Error states, form validation |
| `colors.success` | `#199C59` | Match scores, confirmed actions |
| `colors.warning` | `#FFB74D` | Review flags, expiry warnings |
| `colors.info` | `#D2E8F7` | Informational banners |
| `colors.ffAccent` | `#FF571A` | Brand accent — primary actions, brand marks |
| `colors.accentInk` | `#17181C` | Label text sitting **on** an `ffAccent` fill |

### Brand accent

`ffAccent` is the same orange as web `--ff-accent` (`#ff571a`), so the one
saturated brand colour is identical on both platforms. Both `ffAccent` and `accentInk` are also **runtime-available** as `currentTheme.colors.ffAccent` / `currentTheme.colors.accentInk` in every mode (dark incl. AMOLED branch + light in `ThemeContext.tsx`), with values identical to the static export — brand colour is mode-invariant, so prefer the runtime keys in components that already consume `useTheme`. Two rules:

- It is the **only** saturated brand colour. `colors.secondary` (`#FF6B6B`) is a
  coral for praise/medal moments, not a general accent.
- A label on a filled `ffAccent` button uses `colors.accentInk`, never
  `colors.text`. Off-white on the orange is 2.95:1 and fails WCAG AA; `accentInk`
  is 5.6:1.

`colors.success` is deliberately the same emerald as web
(`oklch(61.1% 0.147 154)` → `#199C59`, 5.8:1 on `background`) rather than a
mobile-only hue, so "confirmed / eligible" is one colour across web and mobile.

### Elevation Colors

| Token | Value | Use Case |
|---|---|---|
| `colors.elevation1` | `rgba(245,247,248,0.03)` | Lowest raised surface |
| `colors.elevation2` | `rgba(245,247,248,0.03)` | Cards on background |
| `colors.elevation3` | `rgba(245,247,248,0.11)` | Modals, sheets |
| `colors.elevation4` | `rgba(245,247,248,0.12)` | Top-layer elements |

### Semantic Translucent Tokens

| Token | Value | Use Case |
|---|---|---|
| `colors.dividerSubtle` | `rgba(245,247,248,0.05)` | Section dividers |
| `colors.glassSubtle` | `rgba(245,247,248,0.03)` | Glassmorphism backgrounds |
| `colors.overlaySubtle` | `rgba(2,4,4,0.7)` | Screen overlays |
| `colors.shadowLight` | `rgba(0,0,0,0.04)` | Subtle card shadows |
| `colors.shadowMedium` | `rgba(0,0,0,0.08)` | Elevated card shadows |

### Usage

```tsx
// Correct — use theme tokens
<View style={{ backgroundColor: theme.colors.surface, borderColor: theme.colors.border }} />

// Wrong — never hardcode
<View style={{ backgroundColor: '#1a1a1a', borderColor: '#333' }} />
```

**No raw hex in screens/components/navigation.** `rg -n "#[0-9A-Fa-f]{6}\b" apps/mobile/src/screens apps/mobile/src/system/components apps/mobile/src/navigation` must return only documented exemptions (each kept hex carries an inline `exempt:` comment: Google "G" logo paths, external brand colours with no token, per-resource-type data-colour maps, functional shadow/splash black, and test-fixture sentinels). Replace everything else with a theme token (`currentTheme.colors.*` preferred at runtime).

---

## Spacing System

| Token | Value | Use Case |
|---|---|---|
| `spacing.xxs` | `4` | Icon gaps, tight inline spacing |
| `spacing.xs` | `8` | Compact padding, chip inner spacing |
| `spacing.sm` | `12` | Form field padding, list item gaps |
| `spacing.md` | `16` | Standard screen horizontal padding |
| `spacing.lg` | `24` | Section spacing, card padding |
| `spacing.xl` | `32` | Between major sections |
| `spacing.xxl` | `40` | Screen-level top/bottom padding |
| `layout.headerHeight` | `48` | Header content height (`PremiumHeader`/`SecondaryHeader` row minHeight, scaled via `mScale` at use site) |

### Usage

```tsx
// Standard card
<View style={{ padding: theme.spacing.lg, gap: theme.spacing.sm }} />

// Screen horizontal padding
<View style={{ paddingHorizontal: theme.spacing.md }} />

// Tight row
<View style={{ gap: theme.spacing.xs }} />
```

---

## Roundness System

| Token | Value | Use Case |
|---|---|---|
| `roundness.sm` | `8` | Chips, tags, small badges |
| `roundness.md` | `12` | Input fields, buttons |
| `roundness.lg` | `16` | Cards, list tiles |
| `roundness.xl` | `20` | Bottom sheets, modals |
| `roundness.full` | `9999` | Pill buttons, avatar rings |

### Usage

```tsx
// Chip/tag
<View style={{ borderRadius: theme.roundness.sm }} />

// Card
<View style={{ borderRadius: theme.roundness.lg }} />

// Pill button
<View style={{ borderRadius: theme.roundness.full }} />
```

---

## Elevation System

| Token | Value | Use Case |
|---|---|---|
| `elevation.sm` | `2` | Subtle lift on list items |
| `elevation.md` | `6` | Cards, floating buttons |
| `elevation.lg` | `12` | Modals, bottom sheets |

### Usage

```tsx
<View style={{ elevation: theme.elevation.md }} />
```

---

## Typography System

System font, no custom font loaded. The redesign scale lives in the static
`theme.typography` export in `src/theme/index.ts` (2026-12-09 spec section 5):

```tsx
import { theme } from '@/theme';

<Text style={theme.typography.title}>…</Text>
```

| Token | Size | Weight | Line height | Tracking | Use Case |
|---|---|---|---|---|---|
| `typography.screenTitle` | 28 | 800 | 34 | -0.5 | Rare screen titles (never on list screens) |
| `typography.headline` | 20 | 700 | 26 | -0.3 | Section/card headlines |
| `typography.title` | 16 | 600 | 22 | — | Titles, list-item headings |
| `typography.body` | 15 | 400 | 21 | — | Primary body copy |
| `typography.meta` | 12 | 600 | 16 | — | Meta/labels, timestamps |

Secondary/stack headers (`PremiumHeader`/`SecondaryHeader`) are 22/800 max —
that size lives in `PremiumPrimitives.tsx` header styles, not this scale.

### Legacy typography constants

`src/system/constants/typography.ts` (`TYPOGRAPHY`: `h2`, `body`, `label`,
`sectionTitle`, `value`, `badge`) still serves existing `AppText` variants;
keep it working. The previous `@/utils/typography` names documented here
(`largeTitle`, `title1`, …) never shipped as a module and were removed.

---

## Usage Guidelines

### Do

- Always pull colors, spacing, and roundness from `theme`
- Use `alpha()` for opacity variants instead of hardcoded rgba
- Use `colors.success` for match scores, `colors.warning` for expiry, `colors.error` for failures
- Use `colors.textMuted` for secondary text like timestamps and metadata

### Do Not

- Do not hardcode hex values, dp values, or opacity inline in component styles
- Do not add new one-off color values — extend `theme/index.ts` and document here
- Do not use `colors.secondary` (`#FF6B6B`) for anything other than destructive/alert states

---

## Common Components (use before building)

Check `apps/mobile/src/components/` for existing components before building a new one.

| Component | What it is | Use for |
|---|---|---|
| `LoadingView` | Full-screen spinner | Screen-level loading state |
| `ErrorView` | Error with retry button | Screen-level error state |
| `EmptyView` | Empty illustration + message | Empty list/screen states |
| `JobCard` (mobile) | Mobile job card | Feed list items |
| `SectionHeader` | Titled section with optional action | Screen section titles |
| `Divider` | Thin horizontal rule | Between list items, sections |

### Pattern: Every screen must handle 3 states

```tsx
const { data, loading, error } = useSomeHook();

if (loading) return <LoadingView />;
if (error) return <ErrorView error={error} onRetry={refetch} />;
if (!data?.length) return <EmptyView message="Nothing here yet" />;

return <FlatList data={data} ... />;
```

---

## Migration Guide (Hardcoded → Token)

When fixing hardcoded values, replace with theme tokens.

### Colors

| Hardcoded | Token |
|---|---|
| `#020404` | `theme.colors.background` |
| `#F5F7F8` | `theme.colors.primary` / `theme.colors.text` |
| `rgba(245,247,248,0.05)` | `theme.colors.surface` |
| `rgba(245,247,248,0.7)` | `theme.colors.textMuted` |
| `rgba(245,247,248,0.12)` | `theme.colors.border` |
| `#CF6679` | `theme.colors.error` |
| `#03DAC6` | `theme.colors.success` |
| `#FFB74D` | `theme.colors.warning` |
| `#0A0A0B` | `theme.colors.backgroundDeep` |
| `#111113` | `theme.colors.surfaceSolid` |
| `#1C1C1E` | `theme.colors.surfaceElevated` (static) / `currentTheme.colors.elevated` (runtime, both palettes) |
| `rgba(255,255,255,0.08)` | `theme.colors.borderHairline` |

### Spacing

| Hardcoded (dp) | Token |
|---|---|
| `4` | `theme.spacing.xxs` |
| `8` | `theme.spacing.xs` |
| `12` | `theme.spacing.sm` |
| `16` | `theme.spacing.md` |
| `24` | `theme.spacing.lg` |
| `32` | `theme.spacing.xl` |
| `40` | `theme.spacing.xxl` |

### Border Radius

| Hardcoded (dp) | Token |
|---|---|
| `8` | `theme.roundness.sm` |
| `12` | `theme.roundness.md` |
| `16` | `theme.roundness.lg` |
| `20` | `theme.roundness.xl` |
| `9999` / pill | `theme.roundness.full` |

