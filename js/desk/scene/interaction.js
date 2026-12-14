// Pointer, touch and keyboard interaction with the shelf cassettes (Task 7).
//
//   createInteraction(ctx) -> {setHover(slug|null), refresh(), get hover(), dispose()}
//   Emits (via ctx.emit): 'hover' (slug|null, only when the change comes from the user) and 'select' (slug, {source: 'keyboard'|'pointer'|'touch'}).
//   focusProxy(slug, {ring}) focuses a cassette's proxy button; `ring` (true/false) overrides the keyboard-modality guess (nav passes it so focus returning
//   after a window closes shows the ring only when the window was opened with the keyboard).
//   setHover(slug) is the programmatic entry (window.__desk.hover): it moves the 3D lift but emits nothing, main.js drives the panel itself.
//
//   POINTER (mouse/pen): raycast against the shelf cassettes that are home on the shelf (loaded / in-flight ones are excluded); the cursor
//     turns into a pointer over one; click selects. While a reduced-motion fade swap runs, pointer hover changes are ignored.
//   TOUCH: first tap = hover (panel shows the project), a second tap on the same cassette = select, a tap elsewhere clears.
//   KEYBOARD: one real <button class="desk-proxy"> per project, visually hidden but focusable, in shelf (projects) order,
//     aria-label="Open <title>". Focus = hover (and a glowing outline around the cassette when the focus came from the keyboard),
//     Enter / Space (native click) = select. The ring follows the cassette wherever it is: on the shelf, in flight and in the deck door while that
//     tape is loaded (M-1: ring on the deck door while the focused tape is loaded). The buttons are never removed while a cassette is loaded, so stream B can return focus to
//     the button that opened a window.
//   HOVER POSE: a hovered cassette eases 20 mm out of the shelf and tilts 11 degrees toward the camera (instant under reduced motion).
//     Only cassettes at home and while the loader is idle are lifted; an insert/eject lowers them first.
import { Raycaster, Vector2, Quaternion, Vector3, Mesh, Shape, Path, ShapeGeometry, MeshBasicMaterial, DoubleSide } from 'three';
import { CASSETTE } from './cassette.js';

export const HOVER = { out: 0.02, tiltDeg: 11, rate: 14 }; // 20 mm out (brief: 15 mm + 5 mm review pull), 11 degrees toward the camera

function roundedRect(shape, w, h, r) {
  const x = -w / 2, y = -h / 2;
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y); shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r); shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h); shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r); shape.quadraticCurveTo(x, y, x + r, y);
}

// Glowing outline frame (cyan, unlit, not tone mapped so the bloom picks it up). One instance, re-parented to the focused cassette.
function createRing() {
  const o = new Shape(), hole = new Path();
  roundedRect(o, CASSETTE.w + 0.012, CASSETTE.h + 0.012, 0.004);
  roundedRect(hole, CASSETTE.w + 0.003, CASSETTE.h + 0.003, 0.002);
  o.holes.push(hole);
  const geo = new ShapeGeometry(o);
  const mat = new MeshBasicMaterial({ color: 0x4fe3ff, toneMapped: false, side: DoubleSide, transparent: true, opacity: 0.95, depthWrite: false });
  const ring = new Mesh(geo, mat);
  ring.name = 'focusRing'; ring.raycast = () => {}; ring.renderOrder = 5;
  ring.position.z = CASSETTE.d / 2 + 0.0006;
  return ring;
}

const SR_ONLY = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;';

export function createInteraction(ctx) {
  const { container, camera, shelf, projects } = ctx;
  const loader = () => ctx.loader;
  const ray = new Raycaster();
  const ndc = new Vector2();
  const tiltAxis = new Vector3(1, 0, 0);
  const qTilt = new Quaternion();
  const tiltRad = (HOVER.tiltDeg * Math.PI) / 180;
  const amount = new Map(); // slug -> 0..1 current hover pose
  let forceRing = null, hover = null, lastPointerType = 'mouse', focusedSlug = null, touchSlug = null, focusRing = null, ringSlug = null, ringShown = false, disposed = false, pending = null, raf = 0;

  const atHome = (slug) => { const c = shelf.cassettes.get(slug); return !!c && c.parent === shelf.group; };
  const canLift = (slug) => {
    const l = loader();
    return !!slug && atHome(slug) && !(l && (l.busy || l.loaded === slug));
  };
  const fading = () => ctx.reducedMotion && !!loader()?.busy;

  // ----- hover pose ---------------------------------------------------------------------------------------------------------------------
  function applyPose(slug, e) {
    const c = shelf.cassettes.get(slug), home = shelf.homes.get(slug);
    if (!c || !home || c.parent !== shelf.group) return;
    c.position.copy(home.position); c.position.z += HOVER.out * e;
    c.quaternion.copy(qTilt.setFromAxisAngle(tiltAxis, tiltRad * e)).multiply(home.quaternion);
    c.updateMatrixWorld();
  }

  const remove = ctx.addUpdate((dt) => {
    let moving = false;
    const k = ctx.reducedMotion ? 1 : 1 - Math.exp(-dt * HOVER.rate);
    for (const slug of shelf.cassettes.keys()) {
      const cur = amount.get(slug) ?? 0;
      const target = slug === hover && canLift(slug) ? 1 : 0;
      if (cur === target) continue;
      if (!atHome(slug)) { amount.set(slug, 0); continue; } // in flight: the loader owns the pose
      let n = cur + (target - cur) * k;
      if (Math.abs(target - n) < 0.002) n = target;
      amount.set(slug, n);
      applyPose(slug, n);
      if (n !== target) moving = true;
    }
    positionRing();
    return moving;
  });

  // ----- keyboard focus ring ------------------------------------------------------------------------------------------------------------
  function positionRing() {
    if (!focusRing) return;
    const c = ringShown && ringSlug ? shelf.cassettes.get(ringSlug) : null;
    if (c) { if (focusRing.parent !== c) c.add(focusRing); focusRing.visible = true; }
    else { focusRing.removeFromParent(); }
  }
  function setRing(slug, on) {
    focusRing ??= createRing();
    ringSlug = slug; ringShown = on;
    positionRing();
    ctx.requestRender();
  }

  // ----- hover state --------------------------------------------------------------------------------------------------------------------
  function setHoverInternal(slug, userEmit) {
    slug = slug ?? null;
    if (slug === hover) return;
    hover = slug;
    ctx.requestRender();
    if (userEmit) ctx.emit('hover', hover);
  }

  // ----- raycast ------------------------------------------------------------------------------------------------------------------------
  function pick(clientX, clientY) {
    const r = container.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -(((clientY - r.top) / r.height) * 2 - 1));
    camera.updateMatrixWorld();
    ray.setFromCamera(ndc, camera);
    const groups = [];
    for (const [slug, c] of shelf.cassettes) if (atHome(slug) && loader()?.loaded !== slug) groups.push(c);
    const hit = ray.intersectObjects(groups, true)[0];
    if (!hit) return null;
    for (let o = hit.object; o; o = o.parent) if (o.userData?.slug && shelf.cassettes.has(o.userData.slug)) return o.userData.slug;
    return null;
  }

  function onMove(e) {
    if (e.pointerType === 'touch') return;
    pending = e;
    if (!raf) raf = requestAnimationFrame(() => {
      raf = 0;
      const ev = pending; pending = null;
      if (!ev || disposed) return;
      const slug = pick(ev.clientX, ev.clientY);
      container.style.cursor = slug ? 'pointer' : '';
      if (fading()) return;
      setHoverInternal(slug, true);
    });
  }
  function onLeave(e) {
    if (e.pointerType === 'touch') return;
    pending = null;
    container.style.cursor = '';
    if (fading()) return;
    setHoverInternal(focusedSlug, true); // a focused proxy keeps (or regains) its cassette
  }
  const onDown = (e) => { lastPointerType = e.pointerType || lastPointerType; };
  function onClick(e) {
    if (e.target?.closest?.('.desk-proxies')) return;
    const slug = pick(e.clientX, e.clientY);
    if ((e.pointerType || lastPointerType) === 'touch') {
      if (fading()) return;
      if (slug && slug === touchSlug) { touchSlug = null; ctx.emit('select', slug, { source: 'touch' }); return; }
      touchSlug = slug;
      setHoverInternal(slug, true); // a miss clears
      return;
    }
    if (slug) ctx.emit('select', slug, { source: 'pointer' });
  }
  container.addEventListener('pointermove', onMove, { passive: true });
  container.addEventListener('pointerleave', onLeave);
  container.addEventListener('pointerdown', onDown, { passive: true });
  container.addEventListener('click', onClick);

  // Last input modality, so a focus that follows a key press shows the ring even where :focus-visible is unavailable.
  let keyboardModality = false;
  const onKey = (e) => { if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ' || e.key?.startsWith('Arrow')) keyboardModality = true; };
  const onPointerDown = () => { keyboardModality = false; };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onPointerDown, true);

  // ----- proxy buttons ------------------------------------------------------------------------------------------------------------------
  const wrap = document.createElement('div');
  wrap.className = 'desk-proxies'; wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', 'Projects');
  wrap.style.cssText = SR_ONLY;
  const buttons = new Map();
  const panelEl = () => document.getElementById('panel');
  const panelLinks = () => [...(panelEl()?.querySelectorAll('.panel-link') ?? [])];
  const hasLinks = (p) => !!(p.demo || p.code);
  projects.forEach((p, i) => {
    const desc = document.createElement('span');
    desc.id = `desk-desc-${p.slug}`; desc.textContent = [p.dateLabel, p.summary].filter(Boolean).join('. ');
    wrap.appendChild(desc);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'desk-proxy'; b.dataset.slug = p.slug;
    b.setAttribute('aria-label', `Open ${p.title}`);
    b.setAttribute('aria-describedby', desc.id);
    b.textContent = `Open ${p.title}`;
    b.addEventListener('focus', () => {
      touchSlug = null; focusedSlug = p.slug;
      setRing(p.slug, forceRing ?? (keyboardModality || !!b.matches?.(':focus-visible')));
      setHoverInternal(p.slug, true);
    });
    b.addEventListener('blur', (e) => {
      if (e.relatedTarget?.closest?.('#panel')) return; // moving into this project's links: keep the cassette lifted and ringed
      focusedSlug = null;
      setRing(null, false);
      if (hover === p.slug) setHoverInternal(null, true);
    });
    b.addEventListener('click', () => ctx.emit('select', p.slug, { source: 'keyboard' }));
    // Tab: this cassette -> its panel links -> next cassette. Shift+Tab reverses (into the previous cassette's last link, if it has links).
    b.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      if (!e.shiftKey) {
        const links = panelEl()?.dataset.slug === p.slug ? panelLinks() : [];
        if (hasLinks(p) && links.length) { e.preventDefault(); links[0].focus(); }
      } else if (i > 0 && hasLinks(projects[i - 1])) {
        e.preventDefault();
        buttons.get(projects[i - 1].slug).focus(); // renders the previous project in the panel (synchronously, via hover)
        const links = panelLinks();
        if (links.length) links[links.length - 1].focus();
      }
    });
    wrap.appendChild(b); buttons.set(p.slug, b);
  });
  // Panel links hand focus back: Tab past the last link -> next cassette; Shift+Tab before the first -> this cassette.
  const onPanelKey = (e) => {
    if (e.key !== 'Tab' || !e.target.classList?.contains('panel-link')) return;
    const slug = panelEl()?.dataset.slug, links = panelLinks();
    const i = projects.findIndex((p) => p.slug === slug);
    if (i < 0) return;
    if (!e.shiftKey && e.target === links[links.length - 1] && i + 1 < projects.length) { e.preventDefault(); buttons.get(projects[i + 1].slug).focus(); }
    else if (e.shiftKey && e.target === links[0]) { e.preventDefault(); buttons.get(slug).focus(); }
  };
  document.addEventListener('keydown', onPanelKey, true);
  // Focus leaving the cassettes and the panel altogether drops the ring and the hover.
  function onFocusIn(e) {
    if (!focusedSlug) return;
    if (e.target.closest?.('.desk-proxies, #panel')) return;
    focusedSlug = null; setRing(null, false); setHoverInternal(null, true);
  }
  document.addEventListener('focusin', onFocusIn);
  container.appendChild(wrap);

  return {
    get hover() { return hover; },
    setHover(slug) { setHoverInternal(slug, false); },
    refresh() { ctx.requestRender(); },
    focusProxy(slug, { ring = null } = {}) {
      const b = buttons.get(slug);
      if (!b) return false;
      forceRing = ring;
      try {
        if (document.activeElement === b) { setRing(slug, ring ?? ringShown); setHoverInternal(slug, true); } else b.focus();
      } finally { forceRing = null; }
      return document.activeElement === b;
    },
    get ring() { return ringShown && focusRing?.parent ? { slug: ringSlug, parent: focusRing.parent.userData?.slug ?? null, inDeck: focusRing.parent.parent !== shelf.group } : null; },
    buttons,
    dispose() {
      disposed = true; remove();
      cancelAnimationFrame(raf);
      container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerleave', onLeave);
      container.removeEventListener('pointerdown', onDown);
      document.removeEventListener('focusin', onFocusIn);
      container.removeEventListener('click', onClick);
      focusRing?.removeFromParent(); focusRing?.geometry.dispose(); focusRing?.material.dispose();
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('keydown', onPanelKey, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      wrap.remove();
    },
  };
}
