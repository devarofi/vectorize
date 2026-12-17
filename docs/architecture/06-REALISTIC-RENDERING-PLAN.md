# Realistic Rendering (Fur) — Gap Analysis and Plan

> Status: **F1–F4 implemented** (2026-12-17), each as its own commit on `feat/realistic-fur`. Proof: rabbit redrawn with these commands.
>
> Driver: drawing a convincing rabbit (fur, soft shading, fuzzy edges) with Vectorize alone.

## What other editors use for fur and soft realism

| Technique | Where | Notes |
|---|---|---|
| Many tapered hair strokes, clipped to the body | Illustrator (Paintbrush with width profile / art brush), Photoshop (scatter fur brush) | Hair groups by region; darker base layer, lighter tip layer. |
| Blend tool (N steps between two objects, colour + shape) | Illustrator | Smooth tonal steps for volume, long fur via "replace spine". |
| Gradient Mesh / Mesh Fill | Illustrator, CorelDRAW | Photo-real colour. Vectorize already has a Mesh tool. |
| Freeform gradient | Illustrator | Colour points blended freely. Future work. |
| Blend modes (Multiply / Screen) + opacity | Illustrator, Photoshop | Already supported. |
| Feathered (blurred) shading and highlights | all | Blur is supported; shading needs a one-click soft option. |
| Roughen / fuzzy edges | Illustrator Effect ▸ Distort ▸ Roughen, CorelDRAW Roughen brush | Breaks the hard silhouette of a body. |
| Offset path (inner highlight shapes) | all | Already supported. |

## Gaps in Vectorize (audit of `src/`)

Already present: Mesh tool, Gradient tool, blend modes, blur and drop shadow, Offset Path, width-profile tapered brush, Draw Inside, shading from a shape, clipping masks.

Missing → planned:

| # | Feature | Purpose | Where |
|---|---|---|---|
| F1 | **Add Fur** | Fill a shape with tapered hair strokes that follow a direction field, clipped to the shape, in grouped tone layers | `src/core/fur.js`, `store.addFurToSelected`, Object ▸ Add Fur |
| F2 | **Blend** (Make / Release) | N interpolated steps between two shapes (geometry + colour) | `src/core/blend.js`, `store.makeBlend`, Object ▸ Blend |
| F3 | **Soft shading** | Shading and highlights as feathered, multiplied or screened shapes in one click | option on `shadeSelected` + Object ▸ Add soft shading / highlight |
| F4 | **Roughen** | Jitter an outline for a fuzzy, furry silhouette | `src/core/roughen.js`, `store.roughenSelected`, Object ▸ Roughen |

Deferred: Freeform gradient, blend along a spine, hair-direction guides drawn with a brush.

## Acceptance

- Pure geometry lives in `src/core`, with node unit tests (seeded, deterministic).
- One undo step per command; works on path, rect, ellipse and compound shapes.
- Browser test per command; full suites stay green.
- Final proof: the rabbit redrawn using these commands.

## Sources

- https://design.tutsplus.com/tutorials/how-to-add-fur-to-vector-animal-illustrations--vector-889
- https://design.tutsplus.com/tutorials/how-to-create-a-soft-furry-kitten-in-adobe-illustrator--cms-28484
- https://www.skillshare.com/en/classes/illustrating-a-furry-cat-in-adobe-illustrator/93839184
- https://design.tutsplus.com/tutorials/create-a-fluffy-halloween-cat-using-the-paintbrush-tool-and-gradients--vector-5991
- https://learn.corel.com/tutorials/how-to-use-mesh-fill/
- https://www.adobe.com/uk/cc-shared/fragments/products/illustrator/features/texture
