// Pure frame-scheduling policy for the render loop (no DOM/three imports, so it is unit-testable).
//
// Inputs for one loop tick, after all update functions ran:
//   active        some updater returned true this tick ("I changed something and want another tick")
//   wasActive     some updater returned true on the previous tick (so this tick is the settle tick if !active)
//   moving        camera parallax still easing
//   dirty         ctx.requestRender() / resize / invalidateShadows() asked for a frame
//   shadowsDirty  ctx.invalidateShadows() / resize / first frame
//   reducedMotion no continuous loop: render only on demand
//   covered       an opaque window covers the scene: behave like reducedMotion (render on demand only)
//   grainDue      normal motion, nothing else going on: the animated film grain is due a new frame (caller caps it at GRAIN_FPS)
//   hidden        tab hidden or canvas off-screen: never render, never schedule
// Output:
//   render    draw a frame now
//   shadows   also refresh the shadow maps (set renderer.shadowMap.needsUpdate before drawing)
//   schedule  request another tick afterwards
// Settle rule: the tick on which the last updater returns false still renders, with shadows refreshed (the updater has
// just applied its final pose), then the loop idles (reduced motion) or carries on (normal motion).
export const GRAIN_FPS = 24; // idle-visible frames per second: only the grain animates then, so there is no point in 60

export function nextFrameDecision({ active = false, wasActive = false, moving = false, dirty = false, shadowsDirty = false, reducedMotion = false, covered = false, grainDue = true, hidden = false }) {
  if (hidden) return { render: false, shadows: false, schedule: false };
  const settle = wasActive && !active;
  const onDemand = reducedMotion || covered;
  const render = (!onDemand && grainDue) || dirty || moving || active || settle;
  return {
    render,
    shadows: render && (shadowsDirty || active || settle),
    schedule: !onDemand || moving || active,
  };
}
