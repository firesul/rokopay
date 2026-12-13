import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const SHAPE_META = {
  vinyl: { title: 'Tornamesa Hi-Fi', url: '/models/vinyl.glb', scale: 1.08, rotX: 0.44 },
  bar: { title: 'Bar / Antro', url: '/models/bar.glb', scale: 1.06, rotX: 0.14 },
  cafe: { title: 'Cafetería', url: '/models/cafe.glb', scale: 1.16, rotX: 0.24 },
  restaurante: { title: 'Restaurante', url: '/models/restaurante.glb', scale: 1.04, rotX: 0.26 },
  gym: { title: 'Gimnasio', url: '/models/gym.glb', scale: 1.14, rotX: 0.2 }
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

let globalAccent = '#ff5a1f';
let globalSecondary = '#10b981';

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
  ctx.font = 'bold 84px "Plus Jakarta Sans", "Segoe UI Symbol", sans-serif';

  // Chromatic glitch split
  ctx.globalAlpha = 0.78;
  ctx.fillStyle = glitchColor;
  ctx.fillText(glyph, 57, 67);
  ctx.fillStyle = '#00e5ff';
  ctx.fillText(glyph, 71, 61);

  // Colored glowing musical note
  ctx.globalAlpha = 1.0;
  ctx.shadowColor = mainColor;
  ctx.shadowBlur = 18;
  ctx.fillStyle = mainColor;
  ctx.fillText(glyph, 64, 64);

  // Crisp bright highlight core
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(glyph, 63, 63);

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
    // Pre-generate a rich randomized multicolor pool of musical notes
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

    const burstCount = 58;
    for (let i = 0; i < burstCount; i++) {
      const tex = this.texturePool[Math.floor(Math.random() * this.texturePool.length)];
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const sprite = new THREE.Sprite(mat);

      let ox = (Math.random() - 0.5) * 1.9;
      let oy = (Math.random() - 0.5) * 1.5;
      let oz = (Math.random() - 0.5) * 1.9;
      if (originPoints.length > 0) {
        const p = originPoints[Math.floor(Math.random() * originPoints.length)];
        ox = p.x;
        oy = p.y;
        oz = p.z;
      }

      sprite.position.set(ox, oy, oz);
      const baseScale = 0.24 + Math.random() * 0.3;
      sprite.scale.set(baseScale, baseScale, 1);

      const speed = 1.3 + Math.random() * 2.5;
      const dir = new THREE.Vector3(ox, oy, oz).normalize();
      if (dir.lengthSq() < 0.01) dir.set(Math.random() - 0.5, 0.5, Math.random() - 0.5).normalize();

      this.group.add(sprite);
      this.notes.push({
        sprite,
        vx: dir.x * speed + (Math.random() - 0.5) * 1.6,
        vy: dir.y * speed + 0.75 + Math.random() * 1.4,
        vz: dir.z * speed + (Math.random() - 0.5) * 1.6,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.6,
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
        const snap = Math.sin(this.glitchTimer * 85) * 0.13 * strength;
        targetModelGroup.position.x = snap;
        targetModelGroup.position.y = (Math.random() - 0.5) * 0.06 * strength;
        targetModelGroup.scale.set(
          1 + Math.sin(this.glitchTimer * 120) * 0.09 * strength,
          1 - Math.cos(this.glitchTimer * 95) * 0.07 * strength,
          1 + Math.sin(this.glitchTimer * 70) * 0.07 * strength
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

      const glitchStep = t < 0.35 ? Math.sin(n.life * 62 + n.jitterPhase) * 0.055 : 0;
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
   Shared GLB Loader + Multicolor Dot Aura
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
        root.rotation.x = -Math.PI / 2;
        root.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(root);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const normScale = (2.4 * (meta.scale || 1)) / maxDim;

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
            const stride = Math.max(1, Math.floor(posAttr.count / 110));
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

function cloneStyledModel(cached, accentHex, secHex, multicolorAura = true) {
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
    if (multicolorAura) {
      auraGeo.setAttribute('color', new THREE.Float32BufferAttribute(cached.auraColors, 3));
    }
    const auraMat = new THREE.PointsMaterial({
      size: 0.044,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      vertexColors: multicolorAura,
      color: multicolorAura ? 0xffffff : accentColor
    });
    const auraPts = new THREE.Points(auraGeo, auraMat);
    auraPts.name = 'dotAura';
    clone.add(auraPts);
  }

  return clone;
}

function recolorModel(modelObj, accentHex, secHex) {
  if (!modelObj) return;
  const accentColor = new THREE.Color(accentHex);
  const secColor = new THREE.Color(secHex);
  modelObj.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const matName = (child.material.name || '').toLowerCase();
    if (matName.includes('accent')) {
      child.material.color.copy(accentColor);
      if (child.material.emissive) child.material.emissive.copy(accentColor);
    } else if (matName.includes('secondary')) {
      child.material.color.copy(secColor);
      if (child.material.emissive) child.material.emissive.copy(secColor);
    }
  });
}

/* =========================================================
   1. Hero 3D (Left side, restrained gentle motion, auto-cycling)
   ========================================================= */
function initHero3D() {
  const wrap = document.getElementById('hero3dWrap');
  if (!wrap) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, wrap.clientWidth / wrap.clientHeight, 0.1, 100);
  camera.position.set(0, 0.5, 5.15);
  camera.lookAt(0, 0, 0);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (_) {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(wrap.clientWidth, wrap.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  wrap.prepend(renderer.domElement);

  scene.add(new THREE.AmbientLight(0xffffff, 0.8));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.85);
  keyLight.position.set(4, 6, 5);
  scene.add(keyLight);

  const accentLight = new THREE.PointLight(0xff5a1f, 3.6, 14);
  accentLight.position.set(-3.2, 2.2, 3.0);
  scene.add(accentLight);

  const secLight = new THREE.PointLight(0x10b981, 3.0, 14);
  secLight.position.set(3.4, -1.8, 2.5);
  scene.add(secLight);

  const stageGroup = new THREE.Group();
  scene.add(stageGroup);

  const modelHolder = new THREE.Group();
  stageGroup.add(modelHolder);

  // Subtle multicolor orbital ring of dots
  const ringPts = [];
  const ringCols = [];
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    ringPts.push(Math.cos(a) * 2.1, -1.05, Math.sin(a) * 2.1);
    const rgb = hexToRgbObj(MULTICOLOR_PALETTE[i % MULTICOLOR_PALETTE.length]);
    ringCols.push(rgb.r / 255, rgb.g / 255, rgb.b / 255);
  }
  const ringGeo = new THREE.BufferGeometry();
  ringGeo.setAttribute('position', new THREE.Float32BufferAttribute(ringPts, 3));
  ringGeo.setAttribute('color', new THREE.Float32BufferAttribute(ringCols, 3));
  const ringMat = new THREE.PointsMaterial({ size: 0.05, transparent: true, opacity: 0.62, vertexColors: true });
  const ringMesh = new THREE.Points(ringGeo, ringMat);
  stageGroup.add(ringMesh);

  const noteGlitch = new MusicalNoteGlitchSystem(stageGroup);

  let currentKey = null;
  let currentModel = null;
  let currentSamplePts = [];
  let swapTimeout = null;
  let pointerX = 0;
  let pointerY = 0;
  let smoothPtrX = 0;
  let smoothPtrY = 0;

  function triggerStickerGlitch() {
    const sticker = document.getElementById('heroSticker');
    if (!sticker) return;
    sticker.classList.remove('is-glitching');
    void sticker.offsetWidth;
    sticker.classList.add('is-glitching');
    setTimeout(() => sticker.classList.remove('is-glitching'), 450);
  }

  async function showShape(key, { withGlitch = true } = {}) {
    if (!SHAPE_META[key] || key === currentKey) return;
    const prevPts = currentSamplePts;
    currentKey = key;

    const meta = SHAPE_META[key];
    const titleEl = document.getElementById('heroShapeTitle');
    if (titleEl) titleEl.textContent = meta.title;

    if (withGlitch) {
      noteGlitch.trigger(prevPts);
      triggerStickerGlitch();
    }

    try {
      const cached = await loadNormalizedGLB(key);
      if (currentKey !== key) return;

      const swapNow = () => {
        if (currentKey !== key) return;
        if (currentModel) modelHolder.remove(currentModel);
        currentModel = cloneStyledModel(cached, globalAccent, globalSecondary, true);
        currentModel.rotation.x = meta.rotX || 0.2;
        currentSamplePts = cached.samplePts;
        modelHolder.add(currentModel);
      };

      if (swapTimeout) clearTimeout(swapTimeout);
      if (withGlitch) swapTimeout = setTimeout(swapNow, 150);
      else swapNow();
    } catch (err) {
      console.error('Error cargando modelo:', key, err);
    }
  }

  function updateColors(accentHex, secHex) {
    accentLight.color.set(accentHex);
    secLight.color.set(secHex);
    recolorModel(currentModel, accentHex, secHex);
  }

  // Subtle restrained cursor parallax (model does NOT spin wildly or drag freely)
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
    if (document.hidden) return;
    const idx = SHAPE_ORDER.indexOf(currentKey || 'vinyl');
    showShape(SHAPE_ORDER[(idx + 1) % SHAPE_ORDER.length], { withGlitch: true });
  }, 4200);

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (document.hidden) return;
    const t = clock.elapsedTime;

    noteGlitch.update(dt, modelHolder);

    smoothPtrX += (pointerX - smoothPtrX) * 0.06;
    smoothPtrY += (pointerY - smoothPtrY) * 0.06;

    // Restrained, elegant gentle sway (never spins wildly)
    stageGroup.rotation.y = Math.sin(t * 0.65) * 0.34 + smoothPtrX * 0.16;
    stageGroup.rotation.x = Math.cos(t * 0.45) * 0.05 + smoothPtrY * 0.08;
    modelHolder.position.y = Math.sin(t * 1.5) * 0.06;
    ringMesh.rotation.y = -t * 0.25;

    renderer.render(scene, camera);
  }
  animate();

  return { updateColors };
}

/* =========================================================
   2. Hazlo Tuyo — Interactive Venue & Palette Preview
   ========================================================= */
function initConfigurator3D() {
  const wrap = document.getElementById('config3dWrap');
  if (!wrap) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, wrap.clientWidth / wrap.clientHeight, 0.1, 100);
  camera.position.set(0, 0.85, 5.7);
  camera.lookAt(0, 0.1, 0);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (_) {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(wrap.clientWidth, wrap.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  wrap.prepend(renderer.domElement);

  scene.add(new THREE.AmbientLight(0xffffff, 0.8));
  const dirLight = new THREE.DirectionalLight(0xffffff, 1.75);
  dirLight.position.set(3, 6, 5);
  scene.add(dirLight);

  const accentLight = new THREE.PointLight(0xff5a1f, 3.6, 14);
  accentLight.position.set(-3, 2, 3);
  scene.add(accentLight);

  const secLight = new THREE.PointLight(0x10b981, 3.0, 14);
  secLight.position.set(3, -1.5, 2.5);
  scene.add(secLight);

  const rig = new THREE.Group();
  scene.add(rig);

  const baseGeo = new THREE.CylinderGeometry(1.85, 2.05, 0.14, 48);
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x16161d, roughness: 0.45, metalness: 0.65 });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.position.y = -1.48;
  rig.add(baseMesh);

  const frameGeo = new THREE.BoxGeometry(3.6, 2.1, 0.12);
  const frameEdges = new THREE.EdgesGeometry(frameGeo);
  const frameMat = new THREE.LineBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.82 });
  const frameLine = new THREE.LineSegments(frameEdges, frameMat);
  frameLine.position.set(0, 0.15, -1.05);
  rig.add(frameLine);

  const modelHolder = new THREE.Group();
  modelHolder.position.set(0, 0.15, 0.25);
  rig.add(modelHolder);

  let activeAccent = '#ff5a1f';
  let activeSec = '#10b981';
  let selectedVenue = 'Bar / Antro';
  let selectedPreset = 'rokopay';
  let selectedPresetName = 'Hi-Fi Naranja';
  let currentModel = null;
  let currentPts = [];
  let currentKey = null;

  const noteGlitch = new MusicalNoteGlitchSystem(rig);

  async function setVenueShape(key, withGlitch = true) {
    if (!SHAPE_META[key] || key === currentKey) return;
    const prevPts = currentPts;
    currentKey = key;
    if (withGlitch) noteGlitch.trigger(prevPts);

    try {
      const cached = await loadNormalizedGLB(key);
      if (currentKey !== key) return;
      const mount = () => {
        if (currentKey !== key) return;
        if (currentModel) modelHolder.remove(currentModel);
        currentModel = cloneStyledModel(cached, activeAccent, activeSec, true);
        currentModel.scale.multiplyScalar(0.86);
        currentModel.rotation.x = SHAPE_META[key].rotX || 0.2;
        currentPts = cached.samplePts;
        modelHolder.add(currentModel);
      };
      if (withGlitch) setTimeout(mount, 140);
      else mount();
    } catch (_) {}
  }

  function syncSummary() {
    const summaryEl = document.getElementById('configSummary');
    const launchBtn = document.getElementById('configLaunchBtn');
    if (summaryEl) {
      summaryEl.textContent = `Giro: ${selectedVenue} · Paleta: ${selectedPresetName}`;
    }
    if (launchBtn) {
      launchBtn.href = `/crear?venue=${encodeURIComponent(selectedVenue)}&preset=${encodeURIComponent(selectedPreset)}`;
    }
  }

  document.querySelectorAll('#configVenueGrid .config-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#configVenueGrid .config-chip').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      selectedVenue = btn.dataset.venue;
      setVenueShape(btn.dataset.shape, true);
      syncSummary();
    });
  });

  document.querySelectorAll('#configPaletteGrid .palette-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#configPaletteGrid .palette-chip').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      selectedPreset = btn.dataset.preset;
      selectedPresetName = btn.querySelector('span')?.textContent || selectedPreset;
      activeAccent = btn.dataset.accent;
      activeSec = btn.dataset.sec;
      globalAccent = activeAccent;
      globalSecondary = activeSec;

      document.documentElement.style.setProperty('--accent', activeAccent);
      document.documentElement.style.setProperty('--secondary', activeSec);

      accentLight.color.set(activeAccent);
      secLight.color.set(activeSec);
      frameMat.color.set(activeAccent);
      recolorModel(currentModel, activeAccent, activeSec);
      noteGlitch.trigger(currentPts);

      if (heroCtrl) heroCtrl.updateColors(activeAccent, activeSec);
      syncSummary();
    });
  });

  // Constrained smooth angle drag
  let dragging = false;
  let rotY = -0.32;
  let rotX = 0.06;
  let lastX = 0;
  let lastY = 0;

  wrap.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  });
  window.addEventListener('pointerup', () => { dragging = false; });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    rotY += (e.clientX - lastX) * 0.008;
    rotX += (e.clientY - lastY) * 0.005;
    rotX = Math.max(-0.45, Math.min(0.45, rotX));
    lastX = e.clientX;
    lastY = e.clientY;
  });

  window.addEventListener('resize', () => {
    if (!wrap.clientWidth || !wrap.clientHeight) return;
    camera.aspect = wrap.clientWidth / wrap.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(wrap.clientWidth, wrap.clientHeight);
  });

  setVenueShape('bar', false);
  syncSummary();

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (document.hidden) return;
    if (!dragging) rotY += 0.003;

    noteGlitch.update(dt, modelHolder);
    rig.rotation.y += (rotY - rig.rotation.y) * 0.1;
    rig.rotation.x += (rotX - rig.rotation.x) * 0.1;
    renderer.render(scene, camera);
  }
  animate();
  return { setVenueShape };
}

/* =========================================================
   3. Pinned Scroll Steps
   ========================================================= */
function initPinnedScroll() {
  const track = document.getElementById('pinnedTrack');
  const stepButtons = Array.from(document.querySelectorAll('#scrollStepsList .scroll-step-item'));
  const scenes = Array.from(document.querySelectorAll('.stage-scene'));
  const fill = document.getElementById('scrollProgressFill');
  const readout = document.getElementById('stageStepReadout');
  if (!track || !stepButtons.length) return;

  let currentStep = 0;
  function setStep(idx, progressPct) {
    currentStep = Math.max(0, Math.min(3, idx));
    stepButtons.forEach((b, i) => b.classList.toggle('is-active', i === currentStep));
    scenes.forEach((s, i) => s.classList.toggle('is-active', i === currentStep));
    if (readout) readout.textContent = `PASO 0${currentStep + 1} / 04`;
    if (fill) fill.style.width = `${progressPct ?? ((currentStep + 1) / 4) * 100}%`;
  }

  stepButtons.forEach((btn, i) => {
    btn.addEventListener('click', () => setStep(i));
  });

  function onScroll() {
    if (window.innerWidth <= 900) return;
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
   4. Cursor-Reactive Dot-Matrix Background
   ========================================================= */
function initDotsBg() {
  const canvas = document.getElementById('landingDotsBg');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ptr = { x: -9999, y: -9999, active: false };
  let w = 0;
  let h = 0;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', (e) => {
    ptr.x = e.clientX;
    ptr.y = e.clientY;
    ptr.active = true;
  }, { passive: true });
  window.addEventListener('pointerleave', () => { ptr.active = false; }, { passive: true });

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
    if (!reduced) requestAnimationFrame(draw);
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

let heroCtrl = null;
document.addEventListener('DOMContentLoaded', () => {
  initDotsBg();
  heroCtrl = initHero3D();
  initConfigurator3D();
  initPinnedScroll();
  loadLiveMetrics();
});
