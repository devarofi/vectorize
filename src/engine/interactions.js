    if (!g) return;
    this.gesture = null;

    switch (g.mode) {
      case 'anchor-edit': {
        if (g.points) store.commitPathEdit(g.shapeId, g.points, g.handle ? 'Edit Bézier handle' : 'Move path anchor');
        this.renderer.render();
        break;
      }

      case 'pan':
        this.#setCursor(this.spaceDown ? 'grab' : 'default');
        break;

      case 'move': {
        const p = this.#snap(this.#world(e), g.profile);
        const dx = p.x - g.origin.x;
        const dy = p.y - g.origin.y;
        this._pendingPreview = null; // drop queued frames; commit is final
        store.endTransformGesture((draft, markChanged) => {
          if (!g.moved || (dx === 0 && dy === 0)) return;
          markChanged();
          for (const id of g.ids) {
            const found = findShapeById(draft, id);
            if (found) store.applyBoxToShape(found.shape, shiftBounds(found.shape, dx, dy));
          }
        });
        break;
      }

      case 'rotate': {
        const p = this.#world(e);
        const current = Math.atan2(p.y - g.center.y, p.x - g.center.x);
        let finalAngle = (current - g.startAngle) * 180 / Math.PI;
        if (e.shiftKey) finalAngle = Math.round(finalAngle / 15) * 15;
        g.angle = finalAngle;
        store.endTransformGesture((draft, markChanged) => {