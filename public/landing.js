import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// All 5 Sculta .glb models are already exported in standard glTF Y-up!
// Zero -90deg X flip needed; gentle rotX gives optimal front-facing presentation.
const SHAPE_META = {
  vinyl: { url: '/models/vinyl.glb', scale: 1.0, rotX: 0.52, rotY: 0.35 },
  bar: { url: '/models/bar.glb', scale: 0.96, rotX: 0.14, rotY: 0.0 },
  cafe: { url: '/models/cafe.glb', scale: 1.05, rotX: 0.22, rotY: -0.35 },
  restaurante: { url: '/models/restaurante.glb', scale: 1.02, rotX: 0.24, rotY: 0.0 },
  gym: { url: '/models/gym.glb', scale: 1.02, rotX: 0.16, rotY: 0.35 }
};

const SHAPE_ORDER = ['vinyl', 'bar', 'cafe', 'restaurante', 'gym'];
const NOTE_GLYPHS = ['♪', '♫', '♬', '♩'];
const MULTICOLOR_PALETTE = [
  '#ff5a1f',
  '#ff2e93',
  '#00e5ff',
  '#10b981',
  '#fbbf24',
  '#a855f7',
  '#b4ff29',
  '#38bdf8',
  '#fb7185',
  '#f97316'
];

const globalAccent = '#ff5a1f';
const globalSecondary = '#10b981';

function hexToRgbObj(hex) {
  const c = String(hex || '#ff5a1f').replace('#', '');
  return {
    r: parseInt(c.slice(0, 2), 16) || 255,
    g: parseInt(c.slice(2, 4), 16) || 90,
    b: parseInt(c.slice(4, 6), 16) || 31
  };
}

function pickRandomColor() {
  return MULTICOLOR_PALETTE[Math.floor(Math.random() * MULTICOLOR_PALETTE.length)];
}

/* =========================================================
   Random Multicolor Musical-Note Glitch Sprites
   ========================================================= */
function createMulticolorNoteTexture(glyph, mainColor, glitchColor) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 88px "Plus Jakarta Sans", "Segoe UI Symbol", sans-serif';

  ctx.globalAlpha = 0.85;
  ctx.fillStyle = glitchColor;
  ctx.fillText(glyph, 55, 68);
  ctx.fillStyle = '#00e5ff';
  ctx.fillText(glyph, 73, 60);

  ctx.globalAlpha = 1.0;
  ctx.shadowColor = mainColor;
  ctx.shadowBlur = 20;
  ctx.fillStyle = mainColor;
  ctx.fillText(glyph, 64, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

class MusicalNoteGlitchSystem {
  constructor(parentGroup) {
    this.group = new THREE.Group();
    parentGroup.add(this.group);
    this.notes = [];
    this.glitchTimer = 0;
    this.glitchDuration = 0.62;
    this.texturePool = [];
    for (let i = 0; i < 20; i++) {
      const glyph = NOTE_GLYPHS[i % NOTE_GLYPHS.length];
      const main = MULTICOLOR_PALETTE[i % MULTICOLOR_PALETTE.length];
      const alt = MULTICOLOR_PALETTE[(i + 3) % MULTICOLOR_PALETTE.length];
      this.texturePool.push(createMulticolorNoteTexture(glyph, main, alt));
    }
  }

  trigger(originPoints = []) {
    this.glitchTimer = this.glitchDuration;

    while (this.notes.length > 75) {
      const old = this.notes.shift();
      this.group.remove(old.sprite);
      old.sprite.material.dispose();
    }

    const burstCount = 56;
    for (let i = 0; i < burstCount; i++) {
      const tex = this.texturePool[Math.floor(Math.random() * this.texturePool.length)];
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: 1,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);

      let ox = (Math.random() - 0.5) * 1.8;
      let oy = (Math.random() - 0.5) * 1.4;
      let oz = (Math.random() - 0.5) * 1.8;
      if (originPoints.length > 0) {
        const p = originPoints[Math.floor(Math.random() * originPoints.length)];
        ox = p.x;
        oy = p.y;
        oz = p.z;
      }

      sprite.position.set(ox, oy, oz);
      const baseScale = 0.22 + Math.random() * 0.28;
      sprite.scale.set(baseScale, baseScale, 1);

      const speed = 1.2 + Math.random() * 2.3;
      const dir = new THREE.Vector3(ox, oy, oz).normalize();
      if (dir.lengthSq() < 0.01) dir.set(Math.random() - 0.5, 0.5, Math.random() - 0.5).normalize();

      this.group.add(sprite);
      this.notes.push({
        sprite,
        vx: dir.x * speed + (Math.random() - 0.5) * 1.4,
        vy: dir.y * speed + 0.7 + Math.random() * 1.2,
        vz: dir.z * speed + (Math.random() - 0.5) * 1.4,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.58,
        baseScale,
        jitterPhase: Math.random() * Math.PI * 2
      });
    }
  }

  update(dt, targetModelGroup) {
    if (this.glitchTimer > 0) {
      this.glitchTimer = Math.max(0, this.glitchTimer - dt);
      const strength = this.glitchTimer / this.glitchDuration;
      if (targetModelGroup) {
        const snap = Math.sin(this.glitchTimer * 85) * 0.12 * strength;
        targetModelGroup.position.x = snap;
        targetModelGroup.position.y = (Math.random() - 0.5) * 0.05 * strength;
        targetModelGroup.scale.set(
          1 + Math.sin(this.glitchTimer * 120) * 0.08 * strength,
          1 - Math.cos(this.glitchTimer * 95) * 0.06 * strength,
          1 + Math.sin(this.glitchTimer * 70) * 0.06 * strength
        );
      }
    } else if (targetModelGroup) {
      targetModelGroup.position.x += (0 - targetModelGroup.position.x) * 0.2;
      targetModelGroup.position.y += (0 - targetModelGroup.position.y) * 0.2;
      targetModelGroup.scale.x += (1 - targetModelGroup.scale.x) * 0.2;
      targetModelGroup.scale.y += (1 - targetModelGroup.scale.y) * 0.2;
      targetModelGroup.scale.z += (1 - targetModelGroup.scale.z) * 0.2;
    }

    for (let i = this.notes.length - 1; i >= 0; i--) {
      const n = this.notes[i];
      n.life += dt;
      const t = n.life / n.maxLife;
      if (t >= 1) {
        this.group.remove(n.sprite);
        n.sprite.material.dispose();
        this.notes.splice(i, 1);
        continue;
      }

      const glitchStep = t < 0.35 ? Math.sin(n.life * 62 + n.jitterPhase) * 0.05 : 0;
      n.sprite.position.x += n.vx * dt + glitchStep;
      n.sprite.position.y += n.vy * dt;
      n.sprite.position.z += n.vz * dt;
      n.vx *= 0.94;
      n.vz *= 0.94;

      const s = n.baseScale * (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) * 0.62);
      n.sprite.scale.set(s, s, 1);
      n.sprite.material.opacity = t < 0.22 ? 1 : Math.max(0, 1 - (t - 0.22) / 0.78);
    }
  }
}

/* =========================================================
   Shared GLB Loader (Upright Y-Up — NO erroneous -90deg flip)
   ========================================================= */
const gltfLoader = new GLTFLoader();
const modelCache = new Map();

function loadNormalizedGLB(key) {
  if (modelCache.has(key)) return modelCache.get(key);
  const meta = SHAPE_META[key];
  const promise = new Promise((resolve, reject) => {
    gltfLoader.load(
      meta.url,
      (gltf) => {
        const root = gltf.scene;
        // Sculta GLBs are already Y-up: keep root.rotation.x = 0!
        root.rotation.set(0, 0, 0);
        root.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(root);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const normScale = (2.25 * (meta.scale || 1)) / maxDim;

        const wrapper = new THREE.Group();
        root.position.sub(center);
        wrapper.add(root);
        wrapper.scale.setScalar(normScale);

        const samplePts = [];
        const auraPositions = [];
        const auraColors = [];
        wrapper.updateMatrixWorld(true);
        wrapper.traverse((child) => {
          if (child.isMesh && child.geometry?.attributes?.position) {
            const posAttr = child.geometry.attributes.position;
            const stride = Math.max(1, Math.floor(posAttr.count / 100));
            const v = new THREE.Vector3();
            for (let i = 0; i < posAttr.count; i += stride) {
              v.fromBufferAttribute(posAttr, i).applyMatrix4(child.matrixWorld);
              samplePts.push(v.clone());
              auraPositions.push(v.x, v.y, v.z);
              const c = hexToRgbObj(pickRandomColor());
              auraColors.push(c.r / 255, c.g / 255, c.b / 255);
            }
          }
        });

        resolve({ wrapper, samplePts, auraPositions, auraColors });
      },
      undefined,
      (err) => reject(err)
    );
  });
  modelCache.set(key, promise);
  return promise;
}

function cloneStyledModel(cached, accentHex, secHex) {
  const clone = cached.wrapper.clone(true);
  const accentColor = new THREE.Color(accentHex);
  const secColor = new THREE.Color(secHex);

  clone.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    child.material = child.material.clone();
    const matName = (child.material.name || '').toLowerCase();
    if (matName.includes('accent')) {
      child.material.color.copy(accentColor);
      if (child.material.emissive) {
        child.material.emissive.copy(accentColor);
        child.material.emissiveIntensity = 0.55;
      }
    } else if (matName.includes('secondary')) {
      child.material.color.copy(secColor);
      if (child.material.emissive) {
        child.material.emissive.copy(secColor);
        child.material.emissiveIntensity = 0.55;
      }
    }
  });

  if (cached.auraPositions.length > 0) {
    const auraGeo = new THREE.BufferGeometry();
    auraGeo.setAttribute('position', new THREE.Float32BufferAttribute(cached.auraPositions, 3));
    auraGeo.setAttribute('color', new THREE.Float32BufferAttribute(cached.auraColors, 3));
    const auraMat = new THREE.PointsMaterial({
      size: 0.042,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      vertexColors: true
    });
    clone.add(new THREE.Points(auraGeo, auraMat));
  }

  return clone;
}

/* =========================================================
   1. Hero 3D (Larger frame, upright models, restrained motion)
   ========================================================= */
function initHero3D() {
  const wrap = document.getElementById('hero3dWrap');
  if (!wrap) return;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, (wrap.clientWidth || 1) / (wrap.clientHeight || 1), 0.1, 100);
  camera.position.set(0, 0.72, 6.85);
  camera.lookAt(0, -0.05, 0);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (_) {
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(wrap.clientWidth || 1, wrap.clientHeight || 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.24;
  wrap.prepend(renderer.domElement);

  scene.add(new THREE.AmbientLight(0xffffff, 0.88));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.9);
  keyLight.position.set(4, 6, 5);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xffffff, 0.8);
  rimLight.position.set(-4, 3, -4);
  scene.add(rimLight);

  const accentLight = new THREE.PointLight(0xff5a1f, 3.6, 15);
  accentLight.position.set(-3.2, 2.2, 3.2);
  scene.add(accentLight);

  const secLight = new THREE.PointLight(0x10b981, 3.0, 15);
  secLight.position.set(3.4, -1.6, 2.8);
  scene.add(secLight);

  const stageGroup = new THREE.Group();
  scene.add(stageGroup);

  const modelHolder = new THREE.Group();
  stageGroup.add(modelHolder);

  // Subtle multicolor orbital ring of dots cleanly framed inside viewport
  const ringPts = [];
  const ringCols = [];
  for (let i = 0; i < 78; i++) {
    const a = (i / 78) * Math.PI * 2;
    ringPts.push(Math.cos(a) * 1.92, -1.16, Math.sin(a) * 1.92);
    const rgb = hexToRgbObj(MULTICOLOR_PALETTE[i % MULTICOLOR_PALETTE.length]);
    ringCols.push(rgb.r / 255, rgb.g / 255, rgb.b / 255);
  }
  const ringGeo = new THREE.BufferGeometry();
  ringGeo.setAttribute('position', new THREE.Float32BufferAttribute(ringPts, 3));
  ringGeo.setAttribute('color', new THREE.Float32BufferAttribute(ringCols, 3));
  const ringMat = new THREE.PointsMaterial({ size: 0.048, transparent: true, opacity: 0.6, vertexColors: true });
  const ringMesh = new THREE.Points(ringGeo, ringMat);
  stageGroup.add(ringMesh);

  const noteGlitch = new MusicalNoteGlitchSystem(stageGroup);

  let currentKey = null;
  let currentModel = null;
  let currentSamplePts = [];
  let swapTimeout = null;
  const styledModels = new Map();
  let pointerX = 0;
  let pointerY = 0;
  let smoothPtrX = 0;
  let smoothPtrY = 0;
  let heroVisible = true;

  // Pause 3D rendering when hero scrolls completely out of viewport for performance
  const heroObserver = new IntersectionObserver(
    (entries) => { heroVisible = entries[0]?.isIntersecting ?? true; },
    { threshold: 0.05 }
  );
  heroObserver.observe(wrap);

  async function showShape(key, { withGlitch = true } = {}) {
    if (!SHAPE_META[key] || key === currentKey) return;
    const prevPts = currentSamplePts;
    currentKey = key;
    const meta = SHAPE_META[key];

    if (withGlitch) {
      noteGlitch.trigger(prevPts);
    }

    try {
      const cached = await loadNormalizedGLB(key);
      if (currentKey !== key) return;

      if (!styledModels.has(key)) {
        const prepared = cloneStyledModel(cached, globalAccent, globalSecondary);
        prepared.rotation.x = meta.rotX || 0.18;
        prepared.rotation.y = meta.rotY || 0;
        prepared.visible = false;
        modelHolder.add(prepared);
        styledModels.set(key, prepared);
      }

      const swapNow = () => {
        if (currentKey !== key) return;
        if (currentModel) currentModel.visible = false;
        currentModel = styledModels.get(key);
        if (currentModel) currentModel.visible = true;
        currentSamplePts = cached.samplePts;
      };

      if (swapTimeout) clearTimeout(swapTimeout);
      if (withGlitch) swapTimeout = setTimeout(swapNow, 150);
      else swapNow();
    } catch (err) {
      console.error('Error cargando modelo:', key, err);
    }
  }

  window.addEventListener('pointermove', (e) => {
    pointerX = (e.clientX / window.innerWidth) * 2 - 1;
    pointerY = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });

  window.addEventListener('resize', () => {
    if (!wrap.clientWidth || !wrap.clientHeight) return;
    camera.aspect = wrap.clientWidth / wrap.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(wrap.clientWidth, wrap.clientHeight);
  });

  SHAPE_ORDER.forEach((k) => loadNormalizedGLB(k).catch(() => {}));
  showShape('vinyl', { withGlitch: false });

  setInterval(() => {
    if (document.hidden || !heroVisible) return;
    const idx = SHAPE_ORDER.indexOf(currentKey || 'vinyl');
    showShape(SHAPE_ORDER[(idx + 1) % SHAPE_ORDER.length], { withGlitch: true });
  }, 4200);

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (document.hidden || !heroVisible) return;
    const t = clock.elapsedTime;

    noteGlitch.update(dt, modelHolder);

    smoothPtrX += (pointerX - smoothPtrX) * 0.06;
    smoothPtrY += (pointerY - smoothPtrY) * 0.06;

    stageGroup.rotation.y = Math.sin(t * 0.65) * 0.32 + smoothPtrX * 0.14;
    stageGroup.rotation.x = Math.cos(t * 0.45) * 0.04 + smoothPtrY * 0.07;
    modelHolder.position.y = Math.sin(t * 1.45) * 0.05;
    ringMesh.rotation.y = -t * 0.25;

    renderer.render(scene, camera);
  }
  animate();
}

/* =========================================================
   2. GSAP Magnetic Navbar, Buttons & Scroll Reveals
   ========================================================= */
function initGsapMotion() {
  if (typeof window.gsap === 'undefined') return;
  const gsap = window.gsap;
  if (window.ScrollTrigger) gsap.registerPlugin(window.ScrollTrigger);

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return;

  // Hero entrance
  gsap.from('.hero-copy-col > *', {
    y: 22,
    opacity: 0,
    duration: 0.75,
    stagger: 0.09,
    ease: 'power3.out',
    clearProps: 'transform,opacity'
  });

  // Magnetic motion on navbar links (#en-accion, #como-funciona, #codi, #beneficios, #hazlo-tuyo) & CTA buttons
  document.querySelectorAll('.magnetic-nav, .magnetic-btn').forEach((el) => {
    const strength = el.classList.contains('magnetic-nav') ? 0.28 : 0.18;
    el.addEventListener('pointermove', (e) => {
      const rect = el.getBoundingClientRect();
      const dx = (e.clientX - (rect.left + rect.width / 2)) * strength;
      const dy = (e.clientY - (rect.top + rect.height / 2)) * strength;
      gsap.to(el, { x: dx, y: dy, duration: 0.28, ease: 'power3.out' });
    });
    el.addEventListener('pointerleave', () => {
      gsap.to(el, { x: 0, y: 0, duration: 0.45, ease: 'elastic.out(1, 0.45)' });
    });
  });

  // Subtle section scroll reveals
  if (window.ScrollTrigger) {
    document.querySelectorAll('.reveal-section').forEach((sec) => {
      gsap.from(sec, {
        y: 28,
        opacity: 0,
        duration: 0.7,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: sec,
          start: 'top 84%',
          once: true
        }
      });
    });
  }
}

/* =========================================================
   3. 4 GSAP Animated Reference Scenes ("Cómo funciona")
      ONLY plays the active step when section is visible!
   ========================================================= */
function initHowItWorksScenes() {
  const track = document.getElementById('pinnedTrack');
  const stage = document.getElementById('howItWorksStage');
  const stepButtons = Array.from(document.querySelectorAll('#scrollStepsList .scroll-step-item'));
  const scenes = Array.from(document.querySelectorAll('.stage-scene'));
  const fill = document.getElementById('scrollProgressFill');
  const readout = document.getElementById('stageStepReadout');
  if (!track || !stage || !stepButtons.length) return;

  const hasGsap = typeof window.gsap !== 'undefined';
  const gsap = window.gsap;

  let currentStep = 0;
  let isStageVisible = false;
  const timelines = [null, null, null, null];

  function buildTimelines() {
    if (!hasGsap) return;

    // Scene 0: Phone raises, laser scans QR, brackets flash green, toast pops
    const tl0 = gsap.timeline({ repeat: -1, repeatDelay: 0.8, paused: true });
    tl0
      .set('#animScanPhone', { y: 26, rotate: -5 })
      .set('#animScanLaser', { y: 0, opacity: 0.9 })
      .set('#animScanToast', { opacity: 0, y: 12 })
      .to('#animScanPhone', { y: 0, rotate: 0, duration: 0.65, ease: 'power2.out' })
      .to('#animScanLaser', { y: 108, duration: 0.95, ease: 'sine.inOut' })
      .to('#animScanLaser', { y: 12, duration: 0.7, ease: 'sine.inOut' })
      .to('#animCamFrame', { borderColor: '#10b981', scale: 1.06, duration: 0.25 }, '-=0.2')
      .to('#animScanToast', { opacity: 1, y: 0, duration: 0.35, ease: 'back.out(1.7)' })
      .to({}, { duration: 1.1 });
    timelines[0] = tl0;

    // Scene 1: Live typing into search bar & songs sliding in
    const typedEl = document.getElementById('animTypedText');
    const queryStr = 'Enjambre - Dulce';
    const typeState = { len: 0 };
    const tl1 = gsap.timeline({ repeat: -1, repeatDelay: 0.9, paused: true });
    tl1
      .call(() => { if (typedEl) typedEl.textContent = ''; })
      .set(['#animSong1', '#animSong2', '#animSong3'], { opacity: 0, y: 12 })
      .set('#animPedirBtn', { scale: 1 })
      .to(typeState, {
        len: queryStr.length,
        duration: 1.35,
        ease: 'none',
        onUpdate: () => {
          if (typedEl) typedEl.textContent = queryStr.slice(0, Math.round(typeState.len));
        }
      })
      .to('#animSong1', { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' }, 0.55)
      .to('#animSong2', { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' }, 0.85)
      .to('#animSong3', { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' }, 1.12)
      .to('#animPedirBtn', { scale: 1.14, backgroundColor: '#10b981', duration: 0.22 }, '+=0.2')
      .to('#animPedirBtn', { scale: 1, duration: 0.2 })
      .to({}, { duration: 1.1 });
    timelines[1] = tl1;

    // Scene 2: Typing 10-digit cell -> Send CoDi -> Bank Notification drops down -> Paid checkmark
    const phoneEl = document.getElementById('animTypedPhone');
    const phoneStr = '646 123 4567';
    const phoneState = { len: 0 };
    const tl2 = gsap.timeline({ repeat: -1, repeatDelay: 1.0, paused: true });
    tl2
      .call(() => { if (phoneEl) phoneEl.textContent = ''; })
      .set('#animBankNoti', { yPercent: -130, opacity: 0 })
      .set('#animPaidOverlay', { opacity: 0, scale: 0.95 })
      .set('#animSendCodiBtn', { scale: 1 })
      .to(phoneState, {
        len: phoneStr.length,
        duration: 0.95,
        ease: 'none',
        onUpdate: () => {
          if (phoneEl) phoneEl.textContent = phoneStr.slice(0, Math.round(phoneState.len));
        }
      })
      .to('#animSendCodiBtn', { scale: 0.94, duration: 0.14 })
      .to('#animSendCodiBtn', { scale: 1, duration: 0.14 })
      .to('#animBankNoti', { yPercent: 0, opacity: 1, duration: 0.45, ease: 'back.out(1.4)' }, '+=0.15')
      .to('#animBankApprove', { scale: 0.92, duration: 0.14 }, '+=0.55')
      .to('#animBankApprove', { scale: 1.04, duration: 0.14 })
      .to('#animPaidOverlay', { opacity: 1, scale: 1, duration: 0.35, ease: 'power2.out' }, '+=0.1')
      .to({}, { duration: 1.25 });
    timelines[2] = tl2;

    // Scene 3: Phone below launches glowing musical notes up into Wall TV above + equalizer dances + counter ticks
    const revEl = document.getElementById('animTvRev');
    const tl3 = gsap.timeline({ repeat: -1, repeatDelay: 0.9, paused: true });
    tl3
      .call(() => { if (revEl) revEl.textContent = '$145.00'; })
      .set('#animTvSong', { opacity: 0.25, y: 10 })
      .set('.arn-note', { y: 0, opacity: 0, scale: 0.7 })
      .fromTo('#animPhoneBottom', { scale: 0.96 }, { scale: 1.03, duration: 0.22, yoyo: true, repeat: 1 })
      .to('.arn-note', {
        y: -58,
        opacity: 1,
        scale: 1.15,
        duration: 0.65,
        stagger: 0.1,
        ease: 'power2.out'
      }, '-=0.1')
      .to('.arn-note', { opacity: 0, y: -76, duration: 0.28, stagger: 0.08 })
      .to('#animTvSong', { opacity: 1, y: 0, duration: 0.4, ease: 'back.out(1.6)' }, '-=0.35')
      .call(() => { if (revEl) revEl.textContent = '$150.00'; })
      .to('#animTvEq span', {
        height: () => 8 + Math.floor(Math.random() * 20),
        duration: 0.24,
        stagger: 0.05,
        repeat: 5,
        yoyo: true,
        ease: 'sine.inOut'
      }, '-=0.2')
      .to({}, { duration: 0.8 });
    timelines[3] = tl3;
  }

  function syncActiveTimeline() {
    timelines.forEach((tl, idx) => {
      if (!tl) return;
      if (isStageVisible && idx === currentStep) {
        tl.restart();
      } else {
        tl.pause(0);
      }
    });
  }

  function setStep(idx, progressPct) {
    const next = Math.max(0, Math.min(3, idx));
    const changed = next !== currentStep;
    currentStep = next;
    stepButtons.forEach((b, i) => b.classList.toggle('is-active', i === currentStep));
    scenes.forEach((s, i) => s.classList.toggle('is-active', i === currentStep));
    if (readout) readout.textContent = `PASO 0${currentStep + 1} / 04`;
    if (fill) fill.style.width = `${progressPct ?? ((currentStep + 1) / 4) * 100}%`;
    if (changed) syncActiveTimeline();
  }

  buildTimelines();

  // Only animate while #howItWorksStage is actually visible in viewport
  const io = new IntersectionObserver(
    (entries) => {
      isStageVisible = entries[0]?.isIntersecting ?? false;
      syncActiveTimeline();
    },
    { threshold: 0.2 }
  );
  io.observe(stage);

  stepButtons.forEach((btn, i) => {
    btn.addEventListener('click', () => setStep(i));
  });

  function onScroll() {
    const rect = track.getBoundingClientRect();
    const scrollable = track.offsetHeight - window.innerHeight;
    if (scrollable <= 0) return;
    const progress = Math.max(0, Math.min(1, -rect.top / scrollable));
    const idx = Math.min(3, Math.floor(progress * 4));
    setStep(idx, Math.max(12, progress * 100));
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  setStep(0, 25);
}

/* =========================================================
   4. Scoped Live RokoPay UI Preview (Never changes rest of landing)
   ========================================================= */
function initScopedPreview() {
  const sandbox = document.getElementById('previewSandbox');
  if (!sandbox) return;

  const VENUE_SAMPLES = {
    'Bar / Antro': {
      name: 'Bar El Pulso',
      nowSong: 'Daft Punk — Instant Crush',
      nowMeta: 'Pedida por Sofía · VIP',
      q1: 'Zoé — Labios Rotos',
      q2: 'Enjambre — Dulce Soledad',
      mobileSong: 'Caifanes — Afuera',
      revenue: '$285.00 MXN',
      count: '24',
      normal: '$5.00',
      vip: '$15.00'
    },
    'Cafetería': {
      name: 'Café Bruma',
      nowSong: 'Mac DeMarco — Chamber of Reflection',
      nowMeta: 'Pedida por Diego · Normal',
      q1: 'Natalia Lafourcade — Hasta la Raíz',
      q2: 'Siddhartha — Únicos',
      mobileSong: 'León Larregui — Brillas',
      revenue: '$120.00 MXN',
      count: '16',
      normal: '$5.00',
      vip: '$12.00'
    },
    'Restaurante': {
      name: 'Bistró Terraza',
      nowSong: 'Gustavo Cerati — Crimen',
      nowMeta: 'Pedida por Mesa 4 · VIP',
      q1: 'Luis Miguel — La Incondicional',
      q2: 'Café Tacvba — Eres',
      mobileSong: 'Soda Stereo — Persiana Americana',
      revenue: '$195.00 MXN',
      count: '19',
      normal: '$5.00',
      vip: '$15.00'
    },
    'Gimnasio': {
      name: 'Iron Club Gym',
      nowSong: 'Kanye West — Stronger',
      nowMeta: 'Pedida por Carlos · VIP',
      q1: 'Linkin Park — Numb',
      q2: 'The Weeknd — Blinding Lights',
      mobileSong: 'Eminem — Till I Collapse',
      revenue: '$210.00 MXN',
      count: '21',
      normal: '$5.00',
      vip: '$15.00'
    }
  };

  let selectedVenue = 'Bar / Antro';
  let selectedPreset = 'rokopay';
  let selectedPresetName = 'Hi-Fi Naranja';

  function updateSummary() {
    const summaryEl = document.getElementById('configSummary');
    const launchBtn = document.getElementById('configLaunchBtn');
    if (summaryEl) summaryEl.textContent = `Ejemplo: ${selectedVenue} · Paleta: ${selectedPresetName}`;
    if (launchBtn) {
      launchBtn.href = `/crear?venue=${encodeURIComponent(selectedVenue)}&preset=${encodeURIComponent(selectedPreset)}`;
    }
  }

  function applyVenue(venue) {
    const s = VENUE_SAMPLES[venue] || VENUE_SAMPLES['Bar / Antro'];
    selectedVenue = venue;
    const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setText('pvVenueName', s.name);
    setText('pvNowSong', s.nowSong);
    setText('pvNowMeta', s.nowMeta);
    setText('pvQueue1', s.q1);
    setText('pvQueue2', s.q2);
    setText('pvMobileSong', s.mobileSong);
    setText('pvRevenue', s.revenue);
    setText('pvCount', s.count);
    setText('pvNormalPrice', s.normal);
    setText('pvVipPrice', s.vip);
    updateSummary();
  }

  document.querySelectorAll('#configVenueGrid .config-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#configVenueGrid .config-chip').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      applyVenue(btn.dataset.venue);
    });
  });

  document.querySelectorAll('#configPaletteGrid .palette-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#configPaletteGrid .palette-chip').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      selectedPreset = btn.dataset.preset;
      selectedPresetName = btn.querySelector('span')?.textContent || selectedPreset;

      const bg = btn.dataset.bg || '#0a0a0c';
      const surface = btn.dataset.surface || '#131316';
      const accent = btn.dataset.accent || '#ff5a1f';
      const sec = btn.dataset.sec || '#10b981';
      const text = btn.dataset.text || '#f5f5f7';
      const isLight = selectedPreset === 'papel';

      sandbox.style.setProperty('--pv-bg', bg);
      sandbox.style.setProperty('--pv-surface', surface);
      sandbox.style.setProperty('--pv-accent', accent);
      sandbox.style.setProperty('--pv-sec', sec);
      sandbox.style.setProperty('--pv-text', text);
      sandbox.style.setProperty('--pv-muted', isLight ? 'rgba(20, 20, 24, 0.65)' : 'rgba(245, 245, 247, 0.65)');
      sandbox.style.setProperty('--pv-border', isLight ? 'rgba(20, 20, 24, 0.14)' : 'rgba(255, 255, 255, 0.12)');
      updateSummary();
    });
  });

  applyVenue(selectedVenue);
}

/* =========================================================
   5. Cursor-Reactive Dot-Matrix Background
   ========================================================= */
function initDotsBg() {
  const canvas = document.getElementById('landingDotsBg');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ptr = { x: -9999, y: -9999, active: false };
  let w = 0;
  let h = 0;
  let rafId = null;

  function scheduleDraw() {
    if (rafId || document.hidden) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (!document.hidden) draw();
    });
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    scheduleDraw();
  }

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', (e) => {
    ptr.x = e.clientX;
    ptr.y = e.clientY;
    ptr.active = true;
    if (!reduced) scheduleDraw();
  }, { passive: true });
  window.addEventListener('pointerleave', () => {
    ptr.active = false;
    scheduleDraw();
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    } else {
      scheduleDraw();
    }
  });

  resize();

  function draw() {
    ctx.clearRect(0, 0, w, h);
    const spacing = 28;
    const a = hexToRgbObj(globalAccent);
    const cols = Math.ceil(w / spacing) + 1;
    const rows = Math.ceil(h / spacing) + 1;

    for (let r = 0; r < rows; r++) {
      const y0 = r * spacing + 10;
      for (let c = 0; c < cols; c++) {
        let x = c * spacing + 10;
        let y = y0;
        let rad = 1.1;
        let mix = 0;
        if (ptr.active && !reduced) {
          const dx = x - ptr.x;
          const dy = y - ptr.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < 24000) {
            const d = Math.sqrt(d2);
            const t = 1 - d / 155;
            const s = t * t * (3 - 2 * t);
            rad += s * 2.0;
            mix = s;
            if (d > 0.1) {
              x += (dx / d) * s * 5;
              y += (dy / d) * s * 5;
            }
          }
        }
        ctx.fillStyle = mix > 0.05
          ? `rgba(${a.r}, ${a.g}, ${a.b}, ${0.14 + mix * 0.78})`
          : 'rgba(245, 245, 247, 0.13)';
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  draw();
}

async function loadLiveMetrics() {
  try {
    const res = await fetch('/api/rooms');
    if (!res.ok) return;
    const data = await res.json();
    const el = document.getElementById('heroLiveRooms');
    if (el && Array.isArray(data.rooms)) {
      el.textContent = `${data.rooms.length} ${data.rooms.length === 1 ? 'sala' : 'salas'}`;
    }
  } catch (_) {}
}

document.addEventListener('DOMContentLoaded', () => {
  initDotsBg();
  initHero3D();
  initGsapMotion();
  initHowItWorksScenes();
  initScopedPreview();
  loadLiveMetrics();
});
