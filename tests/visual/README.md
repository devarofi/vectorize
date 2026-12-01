# Visual regression baselines

The browser suite keeps its approved visual reference as an SVG file so the baseline remains reviewable in Git diffs and does not require a binary image dependency.

## Current baseline

- File: `baselines/imported-artwork.svg`
- Scenario: import a 640 × 480 SVG containing a red rectangle and green ellipse.
- Capture target: the rendered `#editor-canvas` SVG element; comparison is restricted to the visible artboard bounds, including its white surface and imported shapes.
- Browser environment: Playwright Desktop Chrome, viewport 1440 × 1000, device scale factor 1.
- Comparison: both the actual screenshot and the approved SVG reference are rasterized by Chromium at the same output dimensions. The current artboard and scene transforms are applied to the reference so viewport fitting does not introduce a false mismatch. Pixels outside the artboard are excluded because they belong to the editor workspace's CSS grid/background, not the SVG artwork baseline. Fractional boundary pixels are also excluded: the live screenshot composites partially covered edge pixels against the workspace, while the standalone SVG reference retains transparency there. Only fully covered artboard pixels are compared.
- Per-channel differences of 10 or less are tolerated. The test allows at most 0.2% of pixels to exceed that channel threshold.

The test attaches both the actual screenshot and rasterized baseline to Playwright's failure report when the allowed mismatch ratio is exceeded.

## Updating a baseline intentionally

1. Review the UI/renderer change and decide whether the visual change is expected.
2. Update `baselines/imported-artwork.svg` to the approved appearance. Keep the fixture dimensions, object geometry, fill, stroke, opacity, and stacking order explicit.
3. Run `pnpm test:browser` and inspect the failure attachments if the comparison still differs.
4. Commit the baseline change together with the renderer/UI change and its test explanation.

Do not update a baseline merely to make an unexplained visual regression pass. The SVG reference is intentionally independent from the live renderer DOM and is not generated from the actual screenshot.
