<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../../assets/logo/wordmark-dark.svg">
    <img src="../../../assets/logo/wordmark.svg" alt="Lottorito Brand Identity" width="260">
  </picture>
</p>

# Lottorito Brand &amp; Visual Identity Specification

**Document ID:** `LOT-BRAND-001` | **Version:** 1.0.0 | **Status:** Implemented Base Asset Specification

---

## 1. Executive Summary &amp; Positioning
Lottorito is independent, API-first B2B infrastructure for partner programs, multi-level affiliate/agent networks, attribution, commissions, wallets, and operational reporting.

Unlike consumer-facing lottery games (which rely on sparkling numbers, crossed fingers, or jackpot celebration iconography), Lottorito’s brand identity reflects enterprise reliability, cryptographic ledger accuracy, and seamless partner federation.

## 2. Logo Mark &amp; Construction Geometry

The official logomark consists of two interlocking, facing **L** glyphs:
1. **Left Stem (Primary Platform):** Grounded vertical column with a horizontal return and a 45-degree chamfer.
2. **Right Stem (Federated Partner):** Inverted reciprocal column interlocking with the platform stem across an active diagonal negative space.
3. **Letterform Harmony:** The 45° cut of the logomark directly defines the angled crossbars and terminal strokes of the custom lowercase `t` in the wordmark (`Lottorito`).

### Vector Asset Directory
- Master Light Wordmark: [`assets/logo/wordmark.svg`](../../../assets/logo/wordmark.svg)
- Master Dark Wordmark: [`assets/logo/wordmark-dark.svg`](../../../assets/logo/wordmark-dark.svg)
- Isolated Mark: [`assets/logo/mark.svg`](../../../assets/logo/mark.svg)
- Browser Favicon: [`assets/logo/favicon.svg`](../../../assets/logo/favicon.svg)

## 3. Color Contrast Reference (WCAG 2.2)

Contrast ratios below are calculated from the sRGB relative-luminance formula and refer to the exact foreground/background pair shown. For normal text, WCAG 2.2 AA requires at least 4.5:1 and AAA requires at least 7:1. Meaningful UI components and graphical objects have a separate 3:1 non-text threshold. A brand/logotype exception must not be generalized to functional UI text or controls.

| Foreground | Background | Contrast | Permitted interpretation |
|:---|:---|---:|:---|
| Deep Teal `#00786C` | White `#FFFFFF` | **5.38:1** | AA normal text |
| Deep Teal `#00786C` | Mist `#F3F5F4` | **4.91:1** | AA normal text |
| Deep Teal `#00786C` | Deep Ink `#161A29` | **3.22:1** | Non-text graphics only; not normal text |
| Mint Glow `#2BB3A4` | Deep Ink `#161A29` | **6.66:1** | AA normal text; below AAA normal-text threshold |
| Mint Glow `#2BB3A4` | White `#FFFFFF` | **2.60:1** | Decorative/logo use only; not meaningful UI graphics |
| Deep Ink `#161A29` | White `#FFFFFF` | **17.30:1** | AAA normal text |
| Deep Ink `#161A29` | Mist `#F3F5F4` | **15.80:1** | AAA normal text |

**Usage rules**
- Do not use Mint Glow on white for text, status icons, control boundaries, or other meaningful graphics.
- Do not use Deep Teal on Deep Ink for normal text. It may be used for a meaningful non-text graphic only where the adjacent-color pairing is exactly this one and the rendered geometry remains perceivable.
- Mint Glow on Deep Ink passes AA normal-text contrast, but must not be labelled AAA for normal text.
- Recalculate contrast against the actual adjacent surface whenever a token, opacity, overlay, gradient, or tenant theme changes. Never reuse a ratio for a different background.
- The official logo is a logotype/brand asset; that exception does not certify the same color pairing for application UI.

**Reference:** WCAG 2.2 Success Criteria 1.4.3 (Contrast Minimum), 1.4.6 (Contrast Enhanced), and 1.4.11 (Non-text Contrast). See https://www.w3.org/TR/WCAG22/ and https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.

## 4. UI/UX Multi-Tenant &amp; White-Labeling Guidelines

The following are proposed product UX and white-label constraints for LOT-010; they are not runtime implementation or approved policy until the relevant product/security owners accept them:
1. **White-Label Boundary:** Tenant-facing themes, logos, domains, and localized content are configurable only through approved, versioned tenant assets and a controlled preview-and-publication flow. Branding does not alter tenant identity, legal identity, eligibility, or authorization. Do not permit arbitrary CSS, HTML, or scripts; the Chat Widget requires separate entitlement and validated installation-level tokens.
2. **Platform Attribution:** Preserve Lottorito platform ownership and technical traceability. Contract-approved tenant branding does not rewrite tenant identity or system records. Show visible Lottorito attribution where required by contract.
3. **Bidirectional Script Support (RTL/LTR):**
   - English documentation and interfaces render LTR with the mark preceding the wordmark on the left.
   - Persian documentation and interfaces render RTL (`dir="rtl"`). The mark does not flip horizontally (preserving directional geometry), but component placement aligns with natural Persian reading order.

## 5. Static SVG Asset Safety

The brand SVG set is treated as static, trusted presentation data—not as an executable document. CI enforces a fail-closed allowlist of SVG elements and attributes, rejects DTD/entity declarations, scripts, event handlers, embedded/foreign content, external references, duplicate IDs, and unresolved local fragment references. The validator uses Python's standard-library XML parser and checks the four expected asset files.

This is a repository-level input-safety control. It does not replace browser rendering review, supply-chain review of the source assets, or a full application Content Security Policy.

## 6. Bilingual Document Synchronization
- Persian counterpart: [`docs/fa/product/brand-and-visual-identity.md`](../../fa/product/brand-and-visual-identity.md)
