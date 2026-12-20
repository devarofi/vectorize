# Context Menu — Behaviour Plan and Implementation Notes

> Goal: right-click menus that follow what is under the pointer and what is selected, with the same structure, ordering and feel as Illustrator's contextual menus. Only behaviour and layout are imitated; labels are plain English and no third-party artwork is used.
>
> Code: `src/core/contextMenus.js` (pure menu builder, unit-tested), `src/ui/contextMenu.js` (popup widget), wiring in `src/main.js`, styles in `src/illustrator-theme.css`.

## 1. Opening behaviour

| Trigger | Behaviour |
|---|---|
| Right-click on canvas | Menu opens at the pointer. The native browser menu is always suppressed over the canvas, layers panel and tool rail. |
| Ctrl+click (macOS) | Same as right-click. |
| `ContextMenu` key / Shift+F10 | Opens at the centre of the current selection, or at the last pointer position when nothing is selected. |
| Long-press (touch, 550 ms, < 8 px movement) | Opens at the touch point. |
| Pointer position | Clamped so the menu never leaves the viewport; flips left/up when it would overflow. Submenus flip to the opposite side when they would overflow. |
| Right-click while a gesture is active | Cancels the gesture first, then opens. |
| Right-click during pen drawing | Pen tools keep their own right-click meaning (finish path) — no menu while a path is being drawn. |

### Selection side effects (mirrors Illustrator)
1. Right-click on an **unselected** object → that object becomes the only selection, then the menu opens for it. With the Selection tool the whole top-level group is picked; with Direct Selection the path itself is.
2. Right-click on an object that is **already in the selection** → selection is kept (so multi-object menus work).
3. Right-click on **empty canvas** → selection is kept; the canvas menu opens. (Illustrator keeps the selection too.)
4. Right-click on a **locked/hidden** object → treated as empty canvas (those objects are not hit-testable).
5. Right-click with Direct Selection on a **picked anchor** → anchor selection kept; on an **unpicked anchor** → that anchor becomes the only picked one; the menu is the anchor menu.
6. Inside isolation mode the hit-test is restricted to the isolated group, and the menu begins with "Exit Isolation Mode".

## 2. Closing behaviour
Esc, click outside, wheel/scroll, window blur/resize, running an item, tool change, or opening another context menu. Focus returns to the canvas.

## 3. Widget behaviour
* Dark panel, 12 px text, 24 px rows, 1 px separators, label left / shortcut right-aligned and dimmed, `▸` for submenus, `✓` column for toggles.
* Hover highlights with the accent colour. Disabled rows are dimmed, ignore hover and clicks.
* Submenus open after 220 ms hover (immediately on `→`/Enter), close when the pointer leaves the chain after 300 ms (diagonal movement toward the open submenu is tolerated).
* Keyboard: `↑/↓` move (wrapping, skipping separators/disabled), `→` opens submenu, `←` closes it, `Enter/Space` runs, `Home/End`, type-ahead on the first letter, `Esc` closes.
* ARIA: `role="menu"`, `role="menuitem"` / `menuitemcheckbox`, `aria-disabled`, `aria-haspopup`, `aria-expanded`.
* A menu with no visible items is never shown.

## 4. Which menu opens (resolution order)

1. Pointer over the **Layers panel row** → *Layer menu*.
2. Pointer over the canvas with **picked anchors** and a path tool (Direct Selection / Anchor tools), pointer on a picked anchor or selected path → *Anchor menu*.
3. Pointer over an **object** (or selection non-empty and pointer on a selected object) → *Object menu*, specialised by what is selected (Section 6).
4. Otherwise → *Canvas menu*.

## 5. Canvas menu (no object under the pointer)
```
Undo                       Ctrl+Z
Redo                       Ctrl+Shift+Z
──────────
Paste                      Ctrl+V      (disabled when clipboard empty)
Paste in Front             Ctrl+F
Paste in Back              Ctrl+B
Paste in Place             Ctrl+Shift+V
──────────
Select All                 Ctrl+A
Deselect                   Ctrl+Shift+A
Select ▸  Inverse · Next Object Above · Next Object Below
──────────
View ▸    Outline ⇄ Preview (✓)   Pixel Preview (✓)   CMYK Soft Proof (✓)
          Zoom In · Zoom Out · Fit Artboard in Window
          Rotate View ▸ 15° CW · 15° CCW · Reset
Rulers (✓)   Show Grid (✓)   Snap to Grid (✓)   Snap to Objects (✓)
Guides ▸  Show/Hide Guides (✓) · Lock Guides (✓) · Clear Guides
          Reset Ruler Origin
──────────
Unlock All                 (only when something is locked)
Show All                   (only when something is hidden)
```
Isolation mode prepends "Exit Isolation Mode".

## 6. Object menu — common items and specialisations

Order (items not applicable are **hidden**; applicable-but-unavailable are **disabled**):

```
[Exit Isolation Mode]                           when isolated
Undo / Redo
──────────
[Isolate Selected Group]                        a single group (isolation currently works on groups only)
Group                       Ctrl+G              ≥ 2 objects
Ungroup                     Ctrl+Shift+G        a group is selected
Make Compound Path          Ctrl+8              ≥ 2 paths
Release Compound Path       Ctrl+Alt+8          a compound path is selected
Make Clipping Mask          Ctrl+7              ≥ 2 objects
Release Clipping Mask       Ctrl+Alt+7          a clipping group is selected
Make Opacity Mask / Release / Invert            by selection
Make Blend                                       ≥ 2 paths (Release Blend removes the generated steps)
Release Envelope / Expand Envelope               an envelope-distorted object (Make Envelope lives in the Distort panel)
──────────
Transform ▸   Move… (Shift+Ctrl+M) · Rotate 90° · Flip Horizontal · Flip Vertical · Transform Each… · Transform Again (Ctrl+D)
Arrange ▸     Bring to Front · Bring Forward · Send Backward · Send to Back
Select ▸      Same Fill Color · Same Stroke Color · Same Opacity · Next Above · Next Below · Inverse
Path ▸        Join · Average ▸ (Both/Horizontal/Vertical) · Outline Stroke · Offset Path… · Smooth   (paths only)
Pathfinder ▸  Unite · Minus Front · Intersect · Exclude · Divide · Trim · Merge · Crop · Outline  (≥ 2 shapes)
Align ▸       Left · Centre · Right · Top · Middle · Bottom · Distribute ▸ …                      (≥ 2 objects)
Effect ▸      Expand Appearance · Add Shading · Add Fur · Roughen · Scatter along Path …
──────────
Cut / Copy / Paste ▸ (Paste, in Front, in Back, in Place)
Duplicate
──────────
Hide                        Ctrl+3
Lock                        Ctrl+2
Delete
```

### Per-type specialisations
| Selection | Added / changed |
|---|---|
| Single group | "Isolate Selected Group", "Ungroup" first. |
| Compound path | "Release Compound Path". |
| Clipping group | "Release Clipping Mask", "Isolate (edit contents)". |
| Opacity-mask group | "Release Opacity Mask", "Invert Mask". |
| Envelope-distorted object | "Release Envelope", "Expand Envelope". |
| Text | "Create Outlines" is shown disabled with a note until text outlining exists; character/paragraph style items live in the panel, not here. |
| Image | "Image Fit ▸ Cover / Contain / Stretch", "Place Image Into…". |
| Open path | "Join" (needs 2+ ends), "Average". |
| Pattern/gradient fill | "Make Pattern" for any artwork selection (creates a tile). |
| Two or more objects | Group / Compound / Clipping / Blend / Pathfinder / Align groups appear. |

## 7. Anchor menu (Direct Selection with anchors picked)
```
Join                       Ctrl+J           ≥ 2 picked end anchors
Average ▸                  Both · Horizontal · Vertical          ≥ 2 anchors
──────────
Convert to Corner · Convert to Smooth · Convert to Symmetric · Break Handles
Delete Anchor Points       Delete
Add Anchor Points          (midpoint of each segment between picked anchors)
──────────
Cut / Copy
Transform ▸ Move by arrow keys hint (Shift = ×10)
Select ▸ All Anchors of Path · Inverse Anchors
──────────
then the Object menu for the owning path
```
Header row shows "N anchors selected" (non-interactive, dimmed).

## 8. Layer menu (right-click on a Layers panel row)
```
New Layer · Duplicate "Layer 2" · Delete "Layer 2"
──────────
Show/Hide Layer · Lock/Unlock Layer · Template (✓)
Layer Colour…
──────────
Select Objects on Layer
Rename…
──────────
Merge Selected Layers / Flatten Artwork   (when applicable)
```
The deleted layer is never the last layer (item disabled).

## 9. Layers/Assets panels — object rows
Right-click on an object row in the Layers panel selects it and shows the Object menu (Section 6).

## 10. Implementation status
Sections 1–9 are implemented, including Release Blend, Make Envelope presets, Transform ▸ Move… (prompt), Edit Contents for clipping groups and Recolor Artwork… (opens the Assets panel). Items listed as 'not implemented' above are left out of the menu rather than shown disabled, except Create Outlines for text (shown disabled).

## 11. Out of scope (documented gaps)
Recent-fonts / Type context items, Perspective Grid items, "Collect for Export", cloud Libraries, "Place and link", Recolor Artwork submenu contents (opens the panel instead), live-effects editing items.

## 12. Test plan
* Unit: `buildContextMenu` for every row of Sections 5–8 (visibility, disabled state, check state, separators collapse, no leading/trailing/double separators).
* Browser: right-click empty canvas, unselected object (selects it), selected object in multi-selection (keeps), group → Ungroup runs, anchor right-click, layer row menu, keyboard navigation, edge clamping, Esc/outside-click close, native menu suppressed.
