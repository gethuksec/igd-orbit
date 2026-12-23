---
version: alpha
name: ORBIT — IGD Group ERP Design System
description: 1:1 design specification for ORBIT (IGD Group multi-branch electronics retail, service center, inventory, finance, HR, POS, and Employee ESS PWA).
colors:
  # Primary Brand — Indonesian Flag Red (Merah)
  primary: "#DC2626"
  primary-hover: "#B91C1C"
  primary-light: "#EF4444"
  primary-50: "#FEF2F2"
  primary-100: "#FEE2E2"
  primary-200: "#FECACA"
  primary-300: "#FCA5A5"
  primary-400: "#F87171"
  primary-500: "#EF4444"
  primary-600: "#DC2626"
  primary-700: "#B91C1C"
  primary-800: "#991B1B"
  primary-900: "#7F1D1D"
  primary-950: "#450A0A"
  on-primary: "#FFFFFF"

  # Light Mode Surfaces & Ink (Desktop ERP & POS)
  canvas: "#F9FAFB"
  surface: "#FFFFFF"
  surface-soft: "#FAFAFA"
  surface-muted: "#F1F5F9"
  surface-subtle: "#F3F4F6"
  ink-primary: "#111827"
  ink-foreground: "#020817"
  ink-secondary: "#374151"
  ink-muted: "#64748B"
  ink-subtle: "#6B7280"
  border: "#E2E8F0"
  border-strong: "#D1D5DB"
  input: "#E2E8F0"
  ring: "#EF4444"

  # Dark Mode Surfaces & Ink (IGDERP-257)
  dark-canvas: "#030712"
  dark-surface: "#111827"
  dark-surface-muted: "#1F2937"
  dark-ink-primary: "#F3F4F6"
  dark-ink-secondary: "#D1D5DB"
  dark-ink-muted: "#9CA3AF"
  dark-border: "#1F2937"
  dark-border-strong: "#374151"
  dark-destructive: "#7F1D1D"

  # Semantic & Status Colors
  success: "#10B981"
  success-strong: "#059669"
  status-ok: "#16A34A"
  warning: "#F59E0B"
  warning-strong: "#D97706"
  status-warn: "#B45309"
  danger: "#EF4444"
  danger-strong: "#DC2626"
  status-bad: "#DC2626"
  info: "#3B82F6"
  info-strong: "#2563EB"
  status-info: "#2563EB"
  status-off: "#CBD5E1"
  garuda-gold: "#FFD700"

  # Public Storefront Hero Red
  public-hero-edge: "#B9051F"
  public-hero-center: "#E11B22"

  # Scoped Employee Mobile PWA (/m — Enterprise Red ESS)
  ess-primary: "#A40509"
  ess-on-primary: "#FFFFFF"
  ess-container: "#C82820"
  ess-canvas: "#F9F6F6"
  ess-card: "#FFFFFF"
  ess-ink: "#271815"
  ess-sub: "#5B403C"
  ess-line: "#E4D5D3"
  ess-success: "#15803D"
  ess-success-bg: "#DCFCE7"
  ess-warning: "#B45309"
  ess-warning-bg: "#FEF3C7"
  ess-error: "#BA1A1A"
  ess-error-bg: "#FFDAD6"

typography:
  # Desktop ERP & POS (System UI Sans + Tabular Monospace)
  brand-wordmark:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: 18px
    fontWeight: 800
    lineHeight: 1.25
    letterSpacing: 0.025em
  page-title:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: 24px
    fontWeight: 500
    lineHeight: 1.33
    letterSpacing: -0.025em
  dashboard-title:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: 30px
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: -0.02em
  section-title:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: -0.02em
  card-title:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.0
    letterSpacing: -0.025em
  kpi-stat-value:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
    fontSize: 28px
    fontWeight: 500
    lineHeight: 1.0
    letterSpacing: 0em
  kpi-executive-value:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: 30px
    fontWeight: 700
    lineHeight: 1.2
  body:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.43
  table-header:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.43
  status-dot:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.4
  mono-code:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.4
  caption:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.33

  # Scoped Employee Mobile PWA (/m — Stitch ESS Typefaces)
  ess-display-lg:
    fontFamily: "Afacad Flux, system-ui, sans-serif"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 1.2
  ess-display-md:
    fontFamily: "Afacad Flux, system-ui, sans-serif"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 1.2
  ess-display-sm:
    fontFamily: "Afacad Flux, system-ui, sans-serif"
    fontSize: 20px
    fontWeight: 700
    lineHeight: 1.25
  ess-body:
    fontFamily: "Instrument Sans, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.43
  ess-mono:
    fontFamily: "Source Code Pro, ui-monospace, monospace"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.4

rounded:
  sm: 4px
  md: 6px
  lg: 8px
  xl: 12px
  2xl: 16px
  3xl: 24px
  full: 9999px

spacing:
  page-pad: 12px
  section-gap: 12px
  grid-gap: 12px
  card-pad: 24px
  card-pad-compact: 16px
  sidebar-width: 280px
  topbar-height: 64px
  pos-topbar-height: 56px
  mobile-max-width: 448px

shadows:
  sm: "0 1px 2px 0 rgba(0, 0, 0, 0.05)"
  md: "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -2px rgba(0, 0, 0, 0.1)"
  lg: "0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -4px rgba(0, 0, 0, 0.1)"
  xl: "0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)"
  frozen-column: "12px 0 16px -12px rgba(0, 0, 0, 0.25)"
  sticky-header-divider: "0 1px 0 0 rgba(0, 0, 0, 0.06)"
  ess-mark-glow: "0 0 36px rgba(164, 5, 9, 0.45)"

components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.md}"
    height: "40px"
    padding: "8px 16px"
  button-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-foreground}"
    borderColor: "{colors.border}"
    rounded: "{rounded.md}"
    height: "40px"
    padding: "8px 16px"
  button-page-cta:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary}"
    borderColor: "#E5E7EB"
    rounded: "{rounded.md}"
    height: "40px"
    padding: "8px 16px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-foreground}"
    borderColor: "{colors.border}"
    rounded: "{rounded.xl}"
    shadow: "{shadows.sm}"
  input:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.input}"
    rounded: "{rounded.md}"
    height: "40px"
    padding: "8px 12px"
  sidebar-nav-active:
    background: "linear-gradient(to right, #DC2626, #EF4444)"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.lg}"
    shadow: "{shadows.lg}"
    padding: "12px 16px"
  sidebar-subnav-active:
    backgroundColor: "{colors.primary-50}"
    textColor: "{colors.primary-700}"
    borderLeft: "2px solid #DC2626"
    rounded: "{rounded.md}"
    padding: "10px 16px"
  table-action-icon:
    width: "32px"
    height: "32px"
    borderColor: "{colors.border}"
    rounded: "{rounded.lg}"
  ess-card:
    backgroundColor: "{colors.ess-card}"
    borderColor: "{colors.ess-line}"
    rounded: "{rounded.2xl}"
    padding: "16px"
    shadow: "{shadows.sm}"
---

# Design System: ORBIT — IGD Group ERP

## 1. Visual Theme & Atmosphere

**ORBIT** is the unified enterprise operations platform for **IGD Group** (multi-branch electronics retail, spare-parts inventory, smartphone repair & Smart Repair workbench, POS cashiering, accounting/finance, purchasing, and HR/payroll) in Indonesia (`id-ID`).

The visual identity pairs **authoritative Indonesian Flag Red (`#DC2626`)** with **high-clarity neutral utility surfaces**. Rather than heavy decorative chrome, the desktop ERP follows a disciplined **"Flat Minimal + Quiet Precision"** (`v2d-red` / `T23`) design philosophy:

- **Crisp Utility Canvas:** Pure white (`#FFFFFF`) operational cards, tables, sidebar, and sticky header sit over a cool light-gray page canvas (`#F9FAFB`), flipping cleanly to deep obsidian (`#030712`) canvas with charcoal-slate (`#111827`) surfaces in Dark Mode (`IGDERP-257`).
- **Strategic Brand Red:** Flag Red (`#DC2626`) is reserved for primary calls-to-action, active navigation gradients (`#DC2626` → `#EF4444`), active filter counts, focus rings, and executive highlights—keeping dense ERP tables calm and scannable.
- **Quiet Data Signal (`v2d-red`):** Statuses in desktop tables use quiet `8px` colored dots beside `13px` muted text (`StatusDot`) instead of visually noisy colored pills. KPI metrics, prices, barcodes, and timestamps use `tabular-nums` monospace typography for vertical column alignment.
- **Flat Minimal Page Headers (`T23`):** Desktop CRUD and operational screens use a lightweight `BreadcrumbHeader` sitting directly on the page canvas—no bulky red gradient banner cards—maximizing vertical workspace for data tables and forms.
- **Four Distinct Product Surfaces:**
  1. **Desktop ERP Shell (`DashboardLayout`)** — 280px collapsible sidebar + 64px top bar + dense workspace (`#DC2626` primary, Light & Dark modes).
  2. **POS Cashier Terminal (`POSLayout`)** — Full-viewport (`100dvh`) distraction-free workspace with a compact 56px header, no sidebar, status/offline banners, and dense 5-column transaction grids.
  3. **Employee Mobile PWA (`/m` — Stitch ESS)** — Mobile-first (`max-w-md` / `448px`) self-service app with its own scoped **Enterprise Crimson (`#A40509`)** palette, warm off-white canvas (`#F9F6F6`), warm espresso ink (`#271815`), rosy hairline borders (`#E4D5D3`), `Afacad Flux` + `Instrument Sans` + `Source Code Pro` typography, and a fixed 5-tab bottom navigation bar.
  4. **Public Customer Portal (`/` & `/track`)** — Customer-facing service tracking & landing experience anchored by a bold crimson gradient hero (`#B9051F` → `#E11B22` → `#B9051F`) with frosted glass (`bg-white/10 backdrop-blur-md`) search and stat tiles.

---

## 2. Color Palette & Roles

### 2.1 Primary Brand Palette — Indonesian Flag Red (`primary` / `indonesia-red`)

| Token | Hex | Role |
| :--- | :--- | :--- |
| `primary-50` | `#FEF2F2` | Active sidebar child item background (light), subtle red hover tint, KPI icon pill tint |
| `primary-100` | `#FEE2E2` | Soft red highlight, pie chart tint, error icon halo |
| `primary-200` | `#FECACA` | Destructive alert border, soft red divider |
| `primary-300` | `#FCA5A5` | Dark-mode active child nav text, secondary chart series, hover card border on public portal |
| `primary-400` | `#F87171` | Dark-mode red accents, dark-mode text links (`dark:text-primary-400`) |
| `primary-500` | `#EF4444` | Active nav gradient end-stop, focus ring (`--ring`), destructive fill (light), danger-500 |
| `primary-600` (`DEFAULT`) | `#DC2626` | **Core Brand Flag Red** — primary buttons, active nav gradient start-stop, avatar gradient, notification dot, active child left border, chart primary series |
| `primary-700` | `#B91C1C` | Primary button hover, active child nav text (light), executive dashboard & chart headings |
| `primary-800` | `#991B1B` | Deep red alert text, high-contrast red hover |
| `primary-900` | `#7F1D1D` | Dark-mode destructive button fill |
| `primary-950` | `#450A0A` | Dark-mode active sidebar child item background, dark-mode error banner surface |

### 2.2 Desktop ERP & POS Surfaces — Light Mode (`:root`)

| Semantic Name | CSS / Tailwind Token | Hex | Role |
| :--- | :--- | :--- | :--- |
| **Page Canvas** | `bg-gray-50` | `#F9FAFB` | Main workspace backdrop behind cards, tables, and headers |
| **Elevated Surface** | `--card` / `bg-white` | `#FFFFFF` | Cards, DataTable containers, Sidebar, Top Bar, Dialogs, Popovers, Inputs |
| **Soft Surface** | `indonesia-white-soft` | `#FAFAFA` | Subtle alternate surface / mobile login canvas |
| **Muted / Secondary Surface** | `--muted` / `--secondary` / `--accent` | `#F1F5F9` | `StatCard` icon container, `TabsList` track, skeleton blocks, ghost/table-row hover (`hover:bg-muted/50`) |
| **Primary Ink** | `text-gray-900` / `--foreground` | `#111827` / `#020817` | Page titles, table primary values, form input text, card headings |
| **Secondary Ink** | `text-gray-700` | `#374151` | Form labels, pagination text, body copy |
| **Muted Ink** | `--muted-foreground` | `#64748B` | Breadcrumb trail, table column headers, subtitles, secondary descriptions, `StatusDot` text |
| **Hairline Border** | `--border` / `--input` | `#E2E8F0` | Card borders, table dividers, sidebar/header edges, input outlines |
| **Strong Border** | `border-gray-300` | `#D1D5DB` | Secondary outlined inputs and pagination buttons |
| **Focus Ring** | `--ring` | `#EF4444` | `2px` focus-visible ring with `2px` offset across all interactive controls |

### 2.3 Desktop ERP & POS Surfaces — Dark Mode (`.dark`, `IGDERP-257`)

Dark mode maps semantic CSS tokens directly onto Tailwind's gray scale so tokenized shadcn components and `dark:` utility classes share identical ink and elevation. **Flag Red (`#DC2626`) stays unchanged in both modes.**

| Semantic Name | CSS / Tailwind Token | Hex | Role |
| :--- | :--- | :--- | :--- |
| **Dark Page Canvas** | `--background` / `dark:bg-gray-950` | `#030712` | Deep obsidian main workspace background (`meta theme-color`) |
| **Dark Elevated Surface** | `--card` / `--popover` / `dark:bg-gray-900` | `#111827` | Cards, DataTables, Sidebar, Top Bar, frozen table columns, tooltips |
| **Dark Muted / Accent** | `--muted` / `--secondary` / `--accent` / `dark:bg-gray-800` | `#1F2937` | Borders, input outlines, hover fills, tab tracks, skeleton placeholders |
| **Dark Primary Ink** | `--foreground` / `dark:text-gray-100` | `#F3F4F6` | Primary headings, labels, and data values |
| **Dark Muted Ink** | `--muted-foreground` / `dark:text-gray-400` | `#9CA3AF` | Table headers, subtitles, metadata, inactive icons |
| **Dark Destructive** | `--destructive` | `#7F1D1D` | Deep crimson destructive button fill in dark mode |

### 2.4 Semantic Status & Data Visualization Colors

| Category | Role | Hex / Tailwind | Usage |
| :--- | :--- | :--- | :--- |
| **Success** | Positive trend / completed | `#10B981` (`success-500`), `#059669` (`success-600`), `#16A34A` (`green-600`) | Sparklines, positive KPI deltas, `StatusDot tone="ok"`, fast-moving stock |
| **Warning** | Pending / caution / offline | `#F59E0B` (`warning-500`), `#D97706` (`warning-600`), `#B45309` (`amber-700`) | Session-expired banner (`amber-50/200`), `StatusDot tone="warn"`, slow-moving stock, POS instruction banner (`orange-50/200`) |
| **Danger** | Error / overdue / delete | `#EF4444` (`danger-500`), `#DC2626` (`danger-600`) | Error alerts (`red-50/200`), delete confirmations, `StatusDot tone="bad"`, dead stock |
| **Info** | Informational / sync | `#3B82F6` (`info-500`), `#2563EB` (`info-600`) | `StatusDot tone="info"`, offline sync banner (`blue-50/200`), service revenue line |
| **Inactive / Neutral** | Disabled / archived | `#CBD5E1` (`slate-300`) | `StatusDot tone="off"` |
| **Accent Gold** | Garuda Gold (supporting) | `#FFD700` / `#FFC700` / `#FFB700` | Brand highlight / tier accents |
| **Charts — Line** | Executive Revenue Trend | `#DC2626` (Penjualan), `#3B82F6` (Servis), `#10B981` (Total) | `2px` monotone Recharts lines on dashed `3 3` Cartesian grid |
| **Charts — Pie** | Sales by Category | `#DC2626`, `#FCA5A5`, `#FEE2E2`, `#FEF2F2`, `#F3F4F6` | Monochromatic Flag Red stepped scale |

### 2.5 Scoped Employee Mobile PWA Palette (`/m` — Stitch ESS, `IGDERP-373`)

Strictly scoped via `ess-*` Tailwind utilities so desktop surfaces never shift.

| Token | Hex | Role |
| :--- | :--- | :--- |
| `ess-primary` | `#A40509` | Enterprise Crimson — Beranda hero banner, primary CTA buttons, active bottom tab icon/label, approval count badge, take-home pay hero card, app mark |
| `ess-onPrimary` | `#FFFFFF` | Text & icons on `ess-primary` |
| `ess-container` | `#C82820` | Secondary crimson container accent |
| `ess-canvas` | `#F9F6F6` | Warm rosy off-white mobile canvas (framed inside `bg-gray-100` on wider viewports) |
| `ess-card` | `#FFFFFF` | Rounded-2xl mobile cards, top screen headers, bottom tab bar |
| `ess-ink` | `#271815` | Deep warm espresso ink for headings, labels, primary values |
| `ess-sub` | `#5B403C` | Warm muted cocoa secondary copy |
| `ess-line` | `#E4D5D3` | Warm hairline borders (`1px solid`, or `border-dashed` for key-value rows) |
| `ess-success` / `ess-successBg` | `#15803D` / `#DCFCE7` | Approved status pills, clock-in/out valid timestamps, leave quota pill, Approve CTA |
| `ess-warning` / `ess-warningBg` | `#B45309` / `#FEF3C7` | Pending / awaiting approval pills (`bg-amber-100 text-amber-700`) |
| `ess-error` / `ess-errorBg` | `#BA1A1A` / `#FFDAD6` | Rejected pills, late clock-in timestamps, payroll deductions, Reject button |

---

## 3. Typography Rules

### 3.1 Desktop ERP & POS Typography

Desktop ERP and POS use the native **System UI Sans** stack (`font-sans`, `antialiased`) for ultra-crisp rendering at small sizes on Windows/macOS/Linux workstations, paired with **System Monospace** (`font-mono tabular-nums`) for all financial, quantitative, and identifier data.

| Level | Font Stack | Size | Weight | Tracking / Line Height | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Brand Wordmark** | System Sans | `18px` (`text-lg`) | `800` (`font-extrabold`) | `tracking-wide` (`0.025em`) | Sidebar header `ORBIT` beside `igd-group.png` (`v1.0` in `12px font-medium text-muted-foreground`) |
| **Executive H1** | System Sans | `30px` (`text-3xl`) | `700` (`font-bold`) | `leading-tight` | Executive Dashboard page heading (`text-indonesia-red-700 dark:text-indonesia-red-300`) |
| **Page H1 (Standard)** | System Sans | `24px` (`text-2xl`) | `500` (`font-medium`) | `tracking-tight` (`-0.025em`) | `BreadcrumbHeader` title across all CRUD & operational pages |
| **POS / Modal H1** | System Sans | `20px` (`text-xl`) | `700` (`font-bold`) | `leading-snug` | POS `Pencatatan Transaksi Penjualan`, standalone modals |
| **Section / Chart H3** | System Sans | `18px` (`text-lg`) | `600`–`700` | `tracking-tight` | `DialogTitle`, `ChartCard` header, section headers |
| **Card Title** | System Sans | `16px` (`text-base`) | `600` (`font-semibold`) | `leading-none tracking-tight` | `CardTitle` |
| **StatCard Metric** | System Mono | `28px` (`text-[28px]`) | `500` (`font-medium`) | `leading-none tabular-nums` | `StatCard` primary metric value |
| **Executive KPI Value** | System Sans | `30px` (`text-3xl`) | `700` (`font-bold`) | `leading-tight` | `KPICard` hero figure |
| **Body & Table Cell** | System Sans | `14px` (`text-sm`) | `400` (`font-normal`) | `leading-5` (`20px`) | Standard body text, table cells, nav items, inputs, buttons (`font-medium`) |
| **Table Header** | System Sans | `14px` (`text-sm`) | `500` (`font-medium`) | `text-muted-foreground` | `TableHead` (`h-12 px-4`) |
| **StatusDot & Mono Code** | Sans / Mono | `13px` (`text-[13px]`) | `400` (`font-normal`) | `tabular-nums` | `StatusDot` labels, product barcodes, SKU/document numbers |
| **Caption / Helper / Form Label** | System Sans | `12px` (`text-xs`) | `400`–`600` | `leading-4` (`16px`) | Subtitles, timestamps, badges (`font-semibold`), filter labels, POS field labels |

### 3.2 Scoped Employee Mobile PWA (`/m`) Typography

Loaded via Google Fonts in `index.html` and scoped exclusively to `/m` via `font-ess-*` classes:

- **Display (`font-ess-display`)**: **`Afacad Flux`** (`600`, `700`) — Screen titles (`20px`–`24px` bold), Beranda employee name (`22px` bold), section headers (`Menu Utama`, `Riwayat Bulan Ini`), avatar initials, login brand title (`27px` bold).
- **Body (`font-ess-body`)**: **`Instrument Sans`** (`400`, `500`, `600`, `700`) — Applied on `.m-shell` root; drives all labels, card descriptions, tab labels (`11px font-medium`), buttons (`14px`–`16px font-bold`), and uppercase micro-labels (`11px font-bold uppercase`).
- **Mono (`font-ess-mono`)**: **`Source Code Pro`** (`500`, `600`) — Clock-in/out times (`08:02`, `--:--`), Take Home Pay (`24px font-semibold`), payroll numbers, NIP codes, and dates.

---

## 4. Layout Principles & Shell Architecture

### 4.1 Desktop ERP Shell (`DashboardLayout`)

- **Viewport Grid:** Full-width fluid container (`min-h-screen w-full overflow-x-hidden`) on `#F9FAFB` (light) / `#030712` (dark).
- **Sidebar (`<aside>`):**
  - Fixed left, width **`280px`**, full height (`h-screen`), `z-40`, `bg-white dark:bg-gray-900`, `border-r border-border shadow-xl`.
  - Smooth `300ms ease-in-out` slide-out (`-translate-x-full`) when collapsed; main wrapper shifts smoothly via `margin-left: 280px` and `width: calc(100% - 280px)`.
  - Below `1024px` (`lg`), sidebar collapses into a left-sliding Radix `Sheet` (`w-[280px] p-0`).
  - **3 Vertical Zones:**
    1. **Logo Bar (`h-16 px-6 border-b`):** `/logo/igd-group.png` (`h-10`) + `ORBIT` (`text-lg font-extrabold`) + `v1.0` (`text-xs text-muted-foreground`).
    2. **Scrollable Navigation (`ScrollArea flex-1 px-4 py-6`, `space-y-1`):** Role- and permission-filtered recursive accordion tree (Dashboard, Master Data, Purchase, Quotation, Service, Inventory, Finance, Staff, Report, Administrator).
    3. **Bottom User Trigger (`Separator` + `p-4`):** Full-width ghost button with `32px` Flag Red gradient avatar, user full name + `(Role)`, email/code, and upward-opening `DropdownMenu` (`Profil`, `Pengaturan`, divider, red `Keluar`).
- **Sticky Top Bar (`<header>`):**
  - Height **`64px`** (`h-16 px-4`), `sticky top-0 z-30`, `bg-white dark:bg-gray-900 border-b border-border shadow-sm`.
  - Left: Sidebar toggle icon button (`Menu` / `X`).
  - Right (`gap-3`): `ThemeToggle` (Sun/Moon), Notification Bell icon button with `8px` (`w-2 h-2`) `#DC2626` unread dot at `top-1.5 right-1.5`, and Account `DropdownMenu` (`32px` avatar + name + role code).
- **Main Content Area (`<main>`):**
  - `min-h-[calc(100vh-4rem)] p-3` (`12px` compact outer padding so wide ERP tables maximize horizontal real estate).
  - Standard page vertical rhythm: `w-full space-y-3` (`12px` vertical gap between bands).

### 4.2 Canonical ERP List Page Anatomy

Every Master Data & operational list screen (e.g., Produk, Pelanggan, Purchase Order, Service Order, Stok, Karyawan) follows this exact top-to-bottom stack inside `space-y-3`:

1. **`BreadcrumbHeader`** — Flat `py-2` header: `Beranda › Modul › Halaman` breadcrumb (`mb-1.5`), `24px font-medium` title + `14px` subtitle on left; right-aligned action group (`gap-2`): `Import` (ghost sm), `Export` (outline sm), and primary CTA (`+ Tambah ...`).
2. **KPI Strip** — `grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3` of 4 `StatCard` components.
3. **`FilterToolbar`** — Single-row flex toolbar: fluid search input (`min-w-[200px] flex-1`) with left search icon + inline Branch dropdown + `Filter` button with active count badge + active removable chips row underneath.
4. **`DataTable`** — White rounded card (`rounded-md border bg-white dark:bg-gray-900`) with bounded vertical scroll (`max-h-[68vh]`), sticky header row, frozen left `Aksi` column (`128px`) + frozen primary identifier column (`220px`–`280px`).
5. **Pagination Bar** — Standalone white card (`rounded-xl border px-6 py-4`) with `Menampilkan X dari Y ...` tabular count on left; `Per Hal` select (`10/20/50/100`) + `Sebelumnya` / `Selanjutnya` buttons on right.

### 4.3 POS Cashier Shell (`POSLayout`)

- Full dynamic viewport (`h-dvh flex flex-col`) with **no sidebar**.
- **Minimal Top Header (`h-14 px-4`):** Left shows `igd-group.png` (`h-9`) + `ORBIT` (`text-sm font-extrabold`); right shows `ThemeToggle`, Notification Bell, and Account dropdown.
- **Contextual Status Banners:** Full-width thin (`py-2`) centered status strips directly under header:
  - Instruction/catalog freshness bar: `bg-orange-50 border-orange-200 text-orange-800` (dark: `orange-950/800/200`).
  - Offline warning bar: `bg-yellow-50 border-yellow-200 text-yellow-800`.
  - Pending offline sync bar: `bg-blue-50 border-blue-200 text-blue-800` with expandable queue panel.
- **Workspace:** Compact `px-4 py-4` form cards (`rounded-lg border shadow-sm`) using `grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3` dense `h-9` (`36px`) form controls.

### 4.4 Employee Mobile PWA Shell (`MobileShell` — `/m`)

- Centered mobile viewport column (`w-full max-w-md` / `448px`) on `bg-ess-canvas` (`#F9F6F6`), framed by `bg-gray-100` on desktop screens.
- **No Global Header:** Each screen renders its own top header:
  - **Beranda (`MHome`):** Full-bleed `bg-ess-primary` (`#A40509`) banner (`px-5 pt-12 pb-4 rounded-b-3xl`) with greeting, `Afacad Flux` name, position · outlet, translucent circular avatar (`bg-white/25`), white shift status pill with `8px` green dot, and GPS radius indicator.
  - **Secondary Screens (`MAbsen`, `MRequest`, `MApproval`, `MSlip`):** Pure white header (`bg-white px-5 pt-12 pb-3 border-b border-ess-line`) with optional `36px` circular back button (`border-ess-line`) and `Afacad Flux` bold title.
- **Fixed 5-Tab Bottom Navigation:** `fixed bottom-0 max-w-md bg-white border-t border-ess-line pt-2 pb-5 z-20` with 5 equal tabs: **Beranda**, **Karyawan**, **Pengajuan**, **Approval** (with `18px` `#A40509` circular pending count badge), and **Profil**. Active tab icon (`24px`) and label (`11px font-medium`) turn `#A40509`; inactive use `#9CA3AF` / `#6B7280`.

---

## 5. Component Stylings

### 5.1 Sidebar Navigation (`MenuGroup` & `MenuItem`)

- **Top-Level Item / Group Trigger:** `w-full px-4 py-3 h-auto rounded-lg gap-3 text-sm font-medium` with `20px` (`w-5 h-5`) Lucide icon and `16px` chevron (`ChevronRight` / `ChevronDown`).
  - **Active (Route or Descendant Active):** `bg-gradient-to-r from-primary-600 to-primary-500 text-white shadow-lg` (`#DC2626` → `#EF4444`).
  - **Default:** `text-foreground hover:bg-muted`.
- **Nested Submenu Rail:** Indented `ml-4 mt-1 space-y-1 border-l-2 border-border pl-4`.
- **Child Item (`variant="child"`):** `px-4 py-2.5 rounded-md text-sm gap-3` with `16px` (`w-4 h-4`) icon.
  - **Active:** `bg-primary-50 dark:bg-primary-950 text-primary-700 dark:text-primary-300 font-semibold border-l-2 border-primary-600 -ml-[3px]` (aligns directly on top of the rail border).
  - **Default:** `text-muted-foreground hover:bg-muted hover:text-foreground`.

### 5.2 Buttons (`components/ui/button.tsx`)

Base: `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50` (`[&_svg]:size-4`).

| Variant | Light Styling | Dark Styling |
| :--- | :--- | :--- |
| `default` (Primary) | `bg-[#DC2626] text-white hover:bg-[#DC2626]/90` | Unchanged Flag Red `#DC2626` |
| `destructive` | `bg-[#EF4444] text-white hover:bg-[#EF4444]/90` | `bg-[#7F1D1D] text-[#F8FAFC]` |
| `outline` | `border border-[#E2E8F0] bg-white hover:bg-[#F1F5F9]` | `border-[#1F2937] bg-[#030712] hover:bg-[#1F2937]` |
| `secondary` | `bg-[#F1F5F9] text-[#0F172A] hover:bg-[#F1F5F9]/80` | `bg-[#1F2937] text-[#F8FAFC]` |
| `ghost` | `bg-transparent hover:bg-[#F1F5F9]` | `hover:bg-[#1F2937]` |
| `link` | `text-[#DC2626] underline-offset-4 hover:underline` | `text-[#DC2626]` |
| **Page Header CTA** | `bg-white text-[#DC2626] border border-gray-200 hover:bg-[#FEF2F2]` | `bg-gray-900 text-[#F87171] border-gray-700 hover:bg-[#450A0A]` |
| **Table Row Action Icon** | `h-8 w-8 rounded-lg border text-muted-foreground hover:bg-muted hover:text-foreground` (Delete: `hover:bg-red-50 hover:text-red-600`) | Delete: `dark:hover:bg-red-950 dark:hover:text-red-400` |

- **Sizes:** `default` (`h-10 px-4 py-2`), `sm` (`h-9 px-3 rounded-md`), `lg` (`h-11 px-8 rounded-md`), `icon` (`h-10 w-10`).

### 5.3 Cards, StatCards & Executive KPI Cards

- **Base `Card`:** `rounded-xl border border-border bg-card text-card-foreground shadow-sm`. `CardHeader`: `p-6 space-y-1.5`. `CardContent`: `p-6 pt-0`.
- **Standard `StatCard` (CRUD List Pages):**
  - Uses base `Card` (`rounded-xl border shadow-sm`) with `p-6`.
  - Top row: `40x40` (`h-10 w-10`) icon badge (`rounded-lg border bg-muted text-muted-foreground`) on left; optional subtle `12px text-muted-foreground` badge text on right.
  - Label: `14px text-muted-foreground mb-1`.
  - Value: `font-mono text-[28px] font-medium tabular-nums leading-none mb-1`.
  - Subtitle: `12px text-muted-foreground`.
- **Executive `KPICard` (Dashboards):**
  - `rounded-lg shadow-md p-4` with alternating visual rhythm across Row 1:
    - Filled Flag Red gradient: `bg-gradient-to-br from-indonesia-red-500 to-indonesia-red-600 text-white` with `bg-white/20` icon box.
    - White left-accented card: `bg-gradient-to-br from-white to-gray-100 dark:from-gray-900 dark:to-gray-800 border-l-4 border-indonesia-red-600` with `text-indonesia-red-600` values.
  - Row 2 semantic gradients: Blue (`from-blue-500 to-blue-600`), Green (`from-green-500 to-green-600`), Purple (`from-purple-500 to-purple-600`), Orange (`from-orange-500 to-orange-600`).
  - Optional 7-day Recharts sparkline (`w-20 h-8`, `#10B981` positive / `#EF4444` negative, `strokeWidth={2}`, no dots).
- **`ChartCard`:** `bg-white dark:bg-gray-900 rounded-lg shadow-md p-6`, bold `#B91C1C` (`dark:text-indonesia-red-300`) `18px` title, optional PNG/CSV download icon buttons, and `h-64` chart viewport.

### 5.4 DataTable (`components/shared/DataTable.tsx`)

- **Container:** `rounded-md border bg-white dark:bg-gray-900` with optional bounded vertical scroll (`max-h-[68vh]`) and `border-separate [border-spacing:0]` so sticky headers work reliably across browsers.
- **Sticky Header (`thead`):** `sticky top-0 z-20 bg-white dark:bg-gray-900`, `h-12 px-4`, `text-sm font-medium text-muted-foreground`, hairline bottom shadow `shadow-[0_1px_0_0_rgba(0,0,0,0.06)]`. Sortable headers show `▲` / `▼`.
- **Frozen Left Columns (`actionsPosition="left"`):**
  - First column (`Aksi`): `sticky left-0`, default width `128px` (fits 3 `32×32` icon buttons; `168px` when 4 buttons), `z-30` in header / `z-10` in body, solid `bg-white dark:bg-gray-900`.
  - Subsequent `stickyLeft` data columns stack automatically; the final frozen column renders a right divider: `border-r border-gray-100 dark:border-gray-800 shadow-[12px_0_16px_-12px_rgba(0,0,0,0.25)]`.
- **Rows & Cells:** `TableRow` has `border-b hover:bg-muted/50 transition-colors`; `TableCell` has `p-4 align-middle text-sm`.
- **States:** Loading renders 5 skeleton rows matching frozen offsets; Empty renders centered `py-16` muted icon + `text-lg font-medium` message.

### 5.5 Status Indicators (`StatusDot` & `Badge`)

- **`StatusDot` (Signature Desktop Pattern):** Always an `8px` (`h-2 w-2 rounded-full`) dot + `8px` gap + `13px` (`text-[13px]`) `text-muted-foreground` label. **Never a heavy pill on desktop ERP tables.**
  - `ok`: `#16A34A` (`bg-green-600`)
  - `warn`: `#B45309` (`bg-amber-700`)
  - `off`: `#CBD5E1` (`bg-slate-300`)
  - `bad`: `#DC2626` (`bg-red-600`)
  - `info`: `#2563EB` (`bg-blue-600`)
- **`Badge` (`components/ui/badge.tsx`):** `rounded-full border px-2.5 py-0.5 text-xs font-semibold` — used for active filter counts (`h-5 min-w-5 px-1.5 text-[11px] bg-primary text-white`) and compact metadata tags (`default`, `secondary`, `destructive`, `outline`).
- **Mobile `/m` Pills:** On `/m` ESS cards only, compact rounded-full status pills (`text-[11px] font-bold px-2.5 py-1`) use tinted ESS status tokens (`ess-successBg/ess-success`, `amber-100/amber-700`, `ess-errorBg/ess-error`).

### 5.6 FilterToolbar & Filter Modal (`components/shared/FilterToolbar.tsx`)

- **Inline Row (`flex flex-wrap items-end gap-3`):**
  1. Search input (`min-w-[200px] flex-1`) with `16px` `Search` icon at `left-3`, `pl-9`.
  2. Optional inline Branch selector.
  3. `Filter` outline button (`SlidersHorizontal` icon + label + `#DC2626` count badge when `activeCount > 0`).
- **Active Filter Chips (`gap-1.5`):** `rounded-full border border-primary/20 bg-primary/5 px-2.5 py-0.5 text-xs font-medium text-primary-700 dark:text-primary-300` with `12px` `X` remove button, followed by an underlined `Hapus semua` text action.
- **Filter Dialog:** Fixed compact width `max-w-sm`, bounded height `max-h-[min(520px,80vh)]`, `p-0` flex column with sticky `border-b px-4 py-3` header (`Filter`), scrollable `space-y-4 px-4 py-4` form body (`h-9` inputs/selects/date ranges/operator-number pairs/switches/async comboboxes), and sticky `border-t px-4 py-3` footer with equal-width `Reset` (ghost) and `Terapkan` (primary) buttons.

### 5.7 Form Controls, Tabs, Dialogs, Tooltips & Toasts

- **Input & Select:** `h-10` (`40px`, or `h-9` `36px` in compact toolbars/POS), `rounded-md border border-input bg-background px-3 py-2 text-sm`, placeholder `text-muted-foreground`, `focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`.
- **Textarea:** `min-h-[80px] rounded-md border border-input bg-background px-3 py-2 text-sm`.
- **Switch:** `36×20px` (`w-9 h-5`) rounded-full track (`bg-gray-200 dark:bg-gray-700`, checked: `bg-primary`), `16×16px` white sliding thumb.
- **Checkbox:** `16×16px` (`h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary`).
- **Tabs:** `TabsList` is `h-10 rounded-md bg-muted p-1`; active `TabsTrigger` elevates with `bg-background text-foreground shadow-sm rounded-sm px-3 py-1.5 text-sm font-medium`.
- **Dialog / Modal:** Centered over `bg-black/80` backdrop (`z-50`), `max-w-lg border bg-background p-6 shadow-lg sm:rounded-lg` with top-right `16px` close `X`.
- **Tooltip:** Portaled at `z-50`, `rounded-md border bg-white dark:bg-gray-900 px-3 py-1.5 text-sm shadow-md`.
- **Toast (`sonner`):** Anchored `top-right`, automatically synced to `resolvedTheme` (`light` / `dark`).

### 5.8 Authentication & Public Surfaces

- **Internal Desktop Login (`/login`):** Soft tinted canvas (`bg-gradient-to-br from-primary-50 via-white to-accent-50 dark:bg-none dark:bg-gray-950`), centered `max-w-md` column: `h-24` IGD Group logo + `30px font-semibold` `ORBIT` heading → `rounded-2xl shadow-xl border border-gray-100 dark:border-gray-800 p-8` white card with leading-icon `py-3 rounded-lg` inputs and full-width `bg-primary-600 hover:bg-primary-700 shadow-lg` `Masuk` button.
- **Employee Mobile Login (`/m/login`):** Clean `#FAFAFA` screen, centered `90×90px` `rounded-[22px]` `#A40509` square mark (`IG` in white `36px` bold) with crimson glow `shadow-[0_0_36px_rgba(164,5,9,0.45)]`, `27px` `Afacad Flux` `IGD Employee`, uppercase `12px` `EMAIL`/`PASSWORD` labels, `rounded-[10px]` inputs, and full-width `#A40509` `Masuk` CTA.
- **Public Portal (`/` & `/track`):** White header (`h-16 bg-white/80 backdrop-blur border-b`) with live green pulsing open-hours dot; crimson gradient hero (`from-[#B9051F] via-[#E11B22] to-[#B9051F]`) with blurred white ambient orbs, `48px`–`60px` extrabold `ORBIT` title, frosted `bg-white/10 backdrop-blur-md border-white/20 rounded-2xl` service tracking box, and 4 frosted metric cards.

---

## 6. Depth, Elevation & Borders

ORBIT uses **crisp 1px borders as the primary structural separator** and reserves shadows strictly for floating chrome, active navigation emphasis, and scroll-boundary cues.

| Elevation Layer | Shadow / Border Treatment | Z-Index | Components |
| :--- | :--- | :--- | :--- |
| **Layer 0 — Canvas** | Flat `#F9FAFB` / `#030712` (mobile `/m`: `#F9F6F6`) | `0` | Page background, `BreadcrumbHeader` |
| **Layer 1 — Content Card** | `1px solid` `--border` + `shadow-sm` (Dashboards: `shadow-md`) | `0` | `Card`, `StatCard`, `DataTable`, Pagination bar, ESS cards |
| **Layer 2 — Frozen Table Cells** | Solid `bg-white dark:bg-gray-900`; last frozen col gets `shadow-[12px_0_16px_-12px_rgba(0,0,0,0.25)]`; sticky `thead` gets `shadow-[0_1px_0_0_rgba(0,0,0,0.06)]` | `10` (body), `20` (head), `30` (frozen head corner) | `DataTable` sticky columns & headers |
| **Layer 3 — Sticky Chrome** | `border-b border-border shadow-sm` (Top bar); `border-t border-ess-line` (Mobile bottom nav) | `20` (mobile nav), `30` (top bar) | Top header bar, Mobile 5-tab bar |
| **Layer 4 — Navigation Drawer** | `border-r border-border shadow-xl` | `40` | Desktop collapsible sidebar |
| **Layer 5 — Active Nav Pill** | `shadow-lg` + `#DC2626` → `#EF4444` gradient | — | Active top-level `MenuGroup` / `MenuItem` |
| **Layer 6 — Overlays & Portals** | `bg-black/80` scrim + `shadow-lg` / `shadow-md` | `50` | `Dialog`, `Sheet`, `DropdownMenu`, `Popover`, `Tooltip`, Search-select dropdown |

---

## 7. Iconography, Brand Assets & Localization

- **Icon Library:** **`lucide-react`** exclusively (consistent `2px` stroke weight, rounded caps/joins).
  - `12px` (`w-3 h-3`): Chip dismiss `X`, inline micro-refresh icons.
  - `14px`–`16px` (`w-3.5 h-3.5` / `w-4 h-4`): Button icons, child nav items, table action icons, search input icons, chevrons, breadcrumb separators.
  - `20px` (`w-5 h-5`): Top-level sidebar icons, `StatCard` icons, top-bar icons (`Menu`, `Bell`, `Sun`/`Moon`), login input icons.
  - `24px` (`w-6 h-6`): Mobile `/m` bottom navigation icons & 2×2 quick-menu tile icons.
- **Brand Assets:**
  - `/logo/igd-group.png` — Primary horizontal/emblem mark (`h-10` sidebar, `h-9` POS, `h-8` public nav, `h-24` login).
  - `/favicon-igd-v2.png` & `/logo/igd-mark-512.png` — PWA & favicon marks.
  - User avatars default to `32×32px` circular `AvatarFallback` with `bg-gradient-to-r from-primary-600 to-primary-500 text-white text-sm` showing the uppercase first initial.
- **Language & Formatting (`id-ID`):**
  - Primary UI language is **Bahasa Indonesia** (`Beranda`, `Pelanggan`, `Produk`, `Gudang`, `Presensi`, `Pengajuan`, `Terapkan`, `Simpan`, `Batal`, `Hapus`, `Keluar`).
  - Currency: `Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 })` → `Rp 1.250.000`.
  - Timezone suffix: `WIB` (`08:00–17:00 WIB`).

---

## 8. Motion & Interactive States

- **Sidebar & Main Reflow:** `transition-all duration-300 ease-in-out` (`300ms`) for sidebar collapse/expand and main container margin shift.
- **Theme Toggle (`ThemeToggle`):** `duration-150` cross-fade + 90° rotation (`rotate-0 scale-100 dark:-rotate-90 dark:scale-0` for Sun; inverse for Moon) with `active:scale-95` press feedback.
- **Dialogs & Sheets:** `tailwindcss-animate` zoom (`zoom-in-95` / `zoom-out-95`), fade (`fade-in-0` / `fade-out-0`), and directional slide (`duration-200` dialogs; `duration-500` open / `duration-300` close for `Sheet`).
- **Micro-interactions:** Standard `transition-colors` on buttons, links, and table rows; `animate-pulse` on skeletons and public open-hours dot; `animate-spin` on `Loader2` spinners.
- **Focus & Disabled States:** Every focusable control uses `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`. Disabled controls use `disabled:pointer-events-none disabled:opacity-50`.

---

## 9. Design Guardrails (Do's and Don'ts)

### Do
- **Do** use `BreadcrumbHeader` (flat on canvas, `24px font-medium` title) for all desktop CRUD and operational pages.
- **Do** use `StatusDot` (`8px` dot + `13px` muted text) for row statuses inside desktop ERP `DataTable` views.
- **Do** pair `font-mono` with `tabular-nums` for `StatCard` figures, barcodes, SKUs, invoice/PO numbers, IDR prices, and timestamps.
- **Do** keep Flag Red (`#DC2626`) identical in both Light and Dark modes, while mapping dark surfaces strictly to `gray-950` (`#030712`), `gray-900` (`#111827`), and `gray-800` (`#1F2937`).
- **Do** place `Aksi` as the leftmost frozen column (`actionsPosition="left"`) with `32×32` bordered icon buttons (`Eye`, `Edit`, `Trash2`) and freeze the primary name/code column beside it with the cast right shadow.
- **Do** keep high-frequency Search and Branch filters inline in `FilterToolbar`, moving secondary filters into the fixed-size `max-w-sm` modal with removable active chips.
- **Do** isolate the warm **Enterprise Crimson (`#A40509`) + `#F9F6F6` + `Afacad Flux` / `Instrument Sans` / `Source Code Pro`** token set exclusively to the `/m` Employee Mobile PWA.

### Don't
- **Don't** add red gradient banner headers to desktop CRUD/list pages (retired in `T23` in favor of flat `BreadcrumbHeader`).
- **Don't** render bright, high-saturation colored status pills inside dense desktop ERP tables—reserve pills for active filter counts, filter chips, and mobile `/m` ESS cards.
- **Don't** use arbitrary off-brand reds on desktop ERP screens (stick to Flag Red `#DC2626` / `primary-*`; reserve `#A40509` strictly for `/m` ESS and `#B9051F`–`#E11B22` strictly for the public portal hero).
- **Don't** introduce decorative gradients inside `StatCard` or `DataTable` surfaces (gradients belong only to active sidebar nav triggers, user avatars, Executive `KPICard`s, and the public hero).
- **Don't** place a sidebar inside `POSLayout` (`/pos`) or a desktop header inside `MobileShell` (`/m`).
- **Don't** raise sticky `DataTable` headers above `z-30`—portaled tooltips, dropdowns, and dialogs live at `z-50` and must always paint above frozen headers.
