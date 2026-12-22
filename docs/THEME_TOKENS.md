# bhaiAI Theme Tokens (Extracted from DIA `D:\Dia-source-1.5.2`)

Source inspected read-only:
- `D:\Dia-source-1.5.2\src\index.css`
- `D:\Dia-source-1.5.2\src\App.tsx`
- `D:\Dia-source-1.5.2\src\components\PanelControls.tsx`
- `D:\Dia-source-1.5.2\src\components\SettingsPanel.tsx`
- `D:\Dia-source-1.5.2\src\components\MemoryDashboard.tsx`
- `D:\Dia-source-1.5.2\src\components\ModelSelector.tsx`
- `D:\Dia-source-1.5.2\src\components\ApiKeyGate.tsx`
- `D:\Dia-source-1.5.2\src\components\TaskHud.tsx`
- `D:\Dia-source-1.5.2\src\components\LiveCaption.tsx`
- `D:\Dia-source-1.5.2\src\components\rightPanelMotion.ts`
- `D:\Dia-source-1.5.2\src\components\MyraaCoreVisualizer.tsx`
- `D:\Dia-source-1.5.2\src\components\automation.css`

## 1. Typography
- `--font-display`: `"Space Grotesk", sans-serif` (weights 400, 500, 600, 700)
- `--font-sans`: `"Inter", ui-sans-serif, system-ui, sans-serif` (weights 300, 400, 500, 600)
- `--font-mono`: `"JetBrains Mono", ui-monospace, SFMono-Regular, monospace` (weights 400, 500)

## 2. Surface & Color Tokens

### DIA Dark (Primary — Exact Match)
- Root canvas: `#020205` (`ApiKeyGate` variant `#050509`)
- Frosted panels / modals: `#060c1af7`, `rgba(2, 2, 6, 0.95)`, `rgba(7, 8, 13, 0.95)`, `rgba(11, 12, 18, 0.95)`
- Composer / caption glass: `rgba(7, 19, 41, 0.90)`, `rgba(8, 15, 30, 0.90)`
- Tooltip / mobile nav glass: `#0a101de8`, `#080e1bde`
- Card / row fill: `rgba(255, 255, 255, 0.03)` (`0.02` subtle, `0.04` modal card, `0.05` hover)
- Hairline borders: `rgba(255, 255, 255, 0.10)`, `rgba(255, 255, 255, 0.05)`, `#ffffff20`
- Grid backdrop: `32px × 32px` at `rgba(255, 255, 255, 0.012)`, `opacity: 0.4`

### DIA Light (bhaiAI Light Mode Adaptation)
Original DIA has no light stylesheet. bhaiAI provides a coherent light theme preserving DIA's typography, radii, translucency, and accent families:
- Root canvas: `#f4f6fb`
- Sidebar / elevated surface: `rgba(255, 255, 255, 0.84)`
- Modal / composer glass: `rgba(255, 255, 255, 0.94)`
- Card / row fill: `rgba(15, 23, 42, 0.03)` (`0.06` hover)
- Hairline borders: `rgba(15, 23, 42, 0.10)` / `rgba(15, 23, 42, 0.06)`
- Text hierarchy: `#0f172a` (primary), `#334155` (secondary), `#64748b` (muted)

### 7 Selectable DIA Atmospheres
1. `charcoal` (Default): Cyan `#22d3ee` & Indigo `#4f46e5` ambient glows (`from-slate-900/50 via-slate-950/30 to-slate-950`)
2. `celestial`: Sky `#0ea5e9` & Cyan `#06b6d4`
3. `violet`: Purple `#a855f7` & Fuchsia `#c026d3`
4. `crimson`: Rose `#f43f5e` & Orange `#ea580c`
5. `emerald`: Emerald `#10b981` & Teal `#0d9488`
6. `gold`: Amber `#f59e0b` & Yellow `#eab308`
7. `rose`: Pink `#ec4899` & Rose `#f43f5e`

### Interactive & Semantic Highlights
- Focus visible ring: `#fda4af` (2px solid, 2px offset)
- Active rail indicator: `#ff778a` with `drop-shadow(0 0 6px #fb355eaa)`
- Semantic status: Emerald (`#34d399`), Amber (`#fbbf24`), Rose (`#fb7185`)

## 3. Radii, Shadows & Motion
- Radii: `24px` modals, `18px` panels, `16px` composer/cards, `12px` grouped rows/buttons, `8px` compact actions, `9999px` pills & toggles
- Shadows: `0 14px 50px rgba(0,0,0,0.45)`, `0 30px 80px rgba(0,0,0,0.6)`, `0 0 50px rgba(0,0,0,0.8)`
- Motion: `1.2s cubic-bezier(0.4, 0, 0.2, 1)` atmosphere transition, `0.3s cubic-bezier(0.22, 1, 0.36, 1)` panel slide, `0.18s ease` nav interactions, full `prefers-reduced-motion: reduce` support.
