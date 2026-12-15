<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="wordmark-dark.svg">
    <img src="wordmark.svg" alt="Lottorito" width="280">
  </picture>
</p>

<p align="center">
  <b>Official Brand Assets &amp; Logo System</b><br>
  <code>LOT-BRAND-001</code> | Version 1.0.0
</p>

---

## Asset Manifest

| File | Format | Usage Context | Minimum Size |
|:---|:---|:---|:---|
| [`wordmark.svg`](wordmark.svg) | SVG (Light) | Documentation headers, marketing surfaces, primary partner portals | 140 px width |
| [`wordmark-dark.svg`](wordmark-dark.svg) | SVG (Dark) | Dark-mode surfaces, code blocks, dark console headers | 140 px width |
| [`mark.svg`](mark.svg) | SVG | App launchers, mobile headers, social avatars, cobranding lockups | 16 px × 16 px |
| [`favicon.svg`](favicon.svg) | SVG | Browser tab icon, PWA manifests, browser bookmarks | 16 px × 16 px |

## Color System

| Role | Hex Code | RGB | Contrast on White | Contrast on Ink |
|:---|:---|:---|:---|:---|
| **Deep Teal** | `#00786C` | 0, 120, 108 | 5.38:1 on white (AA text); 4.91:1 on Mist (AA text) | 3.22:1 on Ink (non-text only) |
| **Mint Glow** | `#2BB3A4` | 43, 179, 164 | 2.60:1 on white (decorative only) | 6.66:1 on Ink (AA text; below AAA) |
| **Deep Ink** | `#161A29` | 22, 26, 41 | 17.30:1 on white (AAA text) | 15.80:1 on Mist (AAA text) |
| **Mist Surface** | `#F3F5F4` | 243, 245, 244 | — | 15.80:1 against Ink (AAA text) |

Ratios use WCAG 2.2 relative luminance. AA normal text requires 4.5:1, AAA normal text 7:1, and meaningful non-text UI components/graphics 3:1. Re-evaluate each actual foreground/background pair; do not transfer a ratio across surfaces. Sources: https://www.w3.org/TR/WCAG22/ and https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.



## Construction &amp; Logic

- **Concept:** Two interlocking, facing **L** glyphs representing bidirectional trust between the core Lottorito platform and independent partner operators.
- **Typography Rhythm:** The 45° diagonal cut on the mark's lower and upper limbs mirrors the crossbar terminations of the custom lowercase `t` letterforms.
- **White-Label Constraint:** Tenant themes and logos may be configured only through approved, versioned assets and controlled preview and publication. Branding does not alter tenant or legal identity, eligibility, or authorization; arbitrary CSS, HTML, and scripts are not permitted. Preserve Lottorito ownership and technical traceability, with visible attribution where contractually required.

## Static SVG Safety

CI accepts only the four expected SVG assets and an explicit allowlist of passive SVG elements/attributes. It rejects scripts, event handlers, DTD/entities, embedded/foreign content, external URLs, duplicate IDs, and broken local references. This is not a full browser or application security audit.

## Bilingual Companion
- مستندات راهنمای فارسی این دارایی‌ها در پوشه متناظر دوزبانه پروژه طبق استاندارد `AGENTS.md` معتبر است.
