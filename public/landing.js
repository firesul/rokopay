import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const SHAPE_META = {
  vinyl: { kicker: 'MODO INSTRUMENTO · GLB', title: 'Tornamesa & Vinilo Hi-Fi', url: '/models/vinyl.glb', scale: 1.05, rotX: 0.42 },
  bar: { kicker: 'CASO DE USO · BAR / ANTRO', title: 'Copa Nocturna & Ritmo DJ', url: '/models/bar.glb', scale: 1.05, rotX: 0.14 },
  cafe: { kicker: 'CASO DE USO · CAFETERÍA', title: 'Taza Espresso & Ambiente Indie', url: '/models/cafe.glb', scale: 1.15, rotX: 0.24 },
  restaurante: { kicker: 'CASO DE USO · RESTAURANTE', title: 'Cloche Lounge & Acústica', url: '/models/restaurante.glb', scale: 1.02, rotX: 0.26 },
  gym: { kicker: 'CASO DE USO · GIMNASIO', title: 'Mancuerna Pro & Pulso', url: '/models/gym.glb', scale: 1.12, rotX: 0.22 }
};

const SHAPE_ORDER = ['vinyl', 'bar', 'cafe', 'restaurante', 'gym'];
const NOTE_GLYPHS = ['♪', '♫', '♬', '♩'];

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

/* =========================================================
   Musical-Note Glitch Particle Texture Generator
   ========================================================= */
function createNoteTexture(glyph, mainColor, glitchColor) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 82px "Plus Jakarta Sans", "Segoe UI Symbol", sans-serif';

  // Chromatic glitch shadow offsets
  ctx.globalAlpha = 0.72;
  ctx.fillStyle = glitchColor;
  ctx.fillText(glyph, 58, 66);
  ctx.fillStyle = '#00e5ff';
  ctx.fillText(glyph, 70, 62);

  // Main bright musical note
  ctx.globalAlpha = 1.0;
  ctx.shadowColor = mainColor;
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(glyph, 64, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/* =========================================================
   Musical-Note Glitch Burst System (WebGL Sprites)
   ========================================================= */
class MusicalNoteGlitchSystem {
  constructor(parentGroup, accentHex, secHex) {
    this.group = new THREE.Group();
    parentGroup.add(this.group);
    this.notes = [];
    this.glitchTimer = 0;
    this.glitchDuration = 0.62;
    this.textures = [];
    this.rebuildTextures(accentHex, secHex);
  }

  rebuildTextures(accentHex, secHex) {
    this.textures.forEach((t) => t.dispose());
    this.textures = NOTE_GLYPHS.map((g, i) =>
      createNoteTexture(g, i % 2 === 0 ? accentHex : secHex, i % 2 === 0 ? secHex : accentHex)
    );
  }

  trigger(originPoints = []) {
    this.glitchTimer = this.glitchDuration;

    // Clear old lingering notes if spammed
    while (this.notes.length > 70) {
      const old = this.notes.shift();
      this.group.remove(old.sprite);
      old.sprite.material.dispose();
    }

    const burstCount = 54;
    for (let i = 0; i < burstCount; i++) {
      const tex = this.textures[i % this.textures.length];
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const sprite = new THREE.Sprite(mat);

      let ox = (Math.random() - 0.5) * 2.0;
      let oy = (Math.random() - 0.5) * 1.6;
      let oz = (Math.random() - 0.5) * 2.0;
      if (originPoints.length > 0) {
        const p = originPoints[Math.floor(Math.random() * originPoints.length)];
        ox = p.x;
        oy = p.y;
        oz = p.z;
      }

      sprite.position.set(ox, oy, oz);
      const baseScale = 0.24 + Math.random() * 0.28;
      sprite.scale.set(baseScale, baseScale, 1);

      const speed = 1.4 + Math.random() * 2.6;
      const dir = new THREE.Vector3(ox, oy, oz).normalize();
      if (dir.lengthSq() < 0.01) dir.set(Math.random() - 0.5, 0.5, Math.random() - 0.5).normalize();

      this.group.add(sprite);
      this.notes.push({
        sprite,
        vx: dir.x * speed + (Math.random() - 0.5) * 1.6,
        vy: dir.y * speed + 0.8 + Math.random() * 1.4,
        vz: dir.z * speed + (Math.random() - 0.5) * 1.6,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.55,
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
        // Horizontal glitch-slice shake + brief digital scale twitch
        const snap = Math.sin(this.glitchTimer * 85) * 0.14 * strength;
        targetModelGroup.position.x = snap;
        targetModelGroup.position.y = (Math.random() - 0.5) * 0.07 * strength;
        targetModelGroup.scale.set(
          1 + Math.sin(this.glitchTimer * 120) * 0.1 * strength,
          1 - Math.cos(this.glitchTimer * 95) * 0.08 * strength,
          1 + Math.sin(this.glitchTimer * 70) * 0.08 * strength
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

      // Glitchy stepped sideways snap + buoyant drift
      const glitchStep = t < 0.35 ? Math.sin(n.life * 60 + n.jitterPhase) * 0.06 : 0;
      n.sprite.position.x += n.vx * dt + glitchStep;
      n.sprite.position.y += n.vy * dt;
      n.sprite.position.z += n.vz * dt;
      n.vx *= 0.94;
      n.vz *= 0.94;

      const s = n.baseScale * (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) * 0.65);
      n.sprite.scale.set(s, s, 1);
      n.sprite.material.opacity = t < 0.2 ? 1 : Math.max(0, 1 - (t - 0.2) / 0.8);
    }
  }
}

/* =========================================================
   Shared GLB Loader + Surface Dot Sampler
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
        // Sculta exports Z-up; rotate -90 deg on X to make Y-up in Three.js
        root.rotation.x = -Math.PI / 2;
        root.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(root);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const normScale = (2.35 * (meta.scale || 1)) / maxDim;

        const wrapper = new THREE.Group();
        root.position.sub(center);
        wrapper.add(root);
        wrapper.scale.setScalar(normScale);

        // Extract sample vertices for musical-note burst origins & dot aura
        const samplePts = [];
        const auraPositions = [];
        wrapper.updateMatrixWorld(true);
        wrapper.traverse((child) => {
          if (child.isMesh && child.geometry?.attributes?.position) {
            const posAttr = child.geometry.attributes.position;
            const stride = Math.max(1, Math.floor(posAttr.count / 120));
            const v = new THREE.Vector3();
            for (let i = 0; i < posAttr.count; i += stride) {
              v.fromBufferAttribute(posAttr, i).applyMatrix4(child.matrixWorld);
              samplePts.push(v.clone());
              auraPositions.push(v.x, v.y, v.z);
            }
          }
        });

        resolve({ wrapper, samplePts, auraPositions });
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

  // Add subtle dot-matrix holographic vertex cloud on top of solid .glb
  if (cached.auraPositions.length > 0) {
    const auraGeo = new THREE.BufferGeometry();
    auraGeo.setAttribute('position', new THREE.Float32BufferAttribute(cached.auraPositions, 3));
    const auraMat = new THREE.PointsMaterial({
      color: accentColor,
      size: 0.048,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false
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
    if (child.name === 'dotAura' && child.material) {
      child.material.color.copy(accentColor);
      return;
    }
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
   Hero 3D Stage (Sculta .glb + Musical-Note Glitch Morph)
   ========================================================= */
function initHero3D() {
  const wrap = document.getElementById('hero3dWrap');
  if (!wrap) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, wrap.clientWidth / wrap.clientHeight, 0.1, 100);
  camera.position.set(0, 0.55, 5.2);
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

  // Studio Lighting
  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.85);
  keyLight.position.set(4, 6, 5);
  scene.add(keyLight);

  const accentLight = new THREE.PointLight(0xff5a1f, 3.5, 14);
  accentLight.position.set(-3.2, 2.2, 3.0);
  scene.add(accentLight);

  const secLight = new THREE.PointLight(0x10b981, 3.0, 14);
  secLight.position.set(3.4, -1.8, 2.5);
  scene.add(secLight);

  const stageGroup = new THREE.Group();
  scene.add(stageGroup);

  const modelHolder = new THREE.Group();
  stageGroup.add(modelHolder);

  // Subtle orbital dot ring
  const ringPts = [];
  for (let i = 0; i < 84; i++) {
    const a = (i / 84) * Math.PI * 2;
    ringPts.push(Math.cos(a) * 2.15, -1.15, Math.sin(a) * 2.15);
  }
  const ringGeo = new THREE.BufferGeometry();
  ringGeo.setAttribute('position', new THREE.Float32BufferAttribute(ringPts, 3));
  const ringMat = new THREE.PointsMaterial({ color: 0xff5a1f, size: 0.045, transparent: true, opacity: 0.55 });
  const ringMesh = new THREE.Points(ringGeo, ringMat);
  stageGroup.add(ringMesh);

  const noteGlitch = new MusicalNoteGlitchSystem(stageGroup, globalAccent, globalSecondary);

  let currentKey = null;
  let currentModel = null;
  let currentSamplePts = [];
  let swapTimeout = null;
  let autoTimer = null;

  let pointerX = 0;
  let pointerY = 0;
  let isDragging = false;
  let dragRotY = 0;
  let dragRotX = 0;
  let lastClientX = 0;
  let lastClientY = 0;

  function triggerCaptionGlitch() {
    const cap = document.querySelector('.hero-3d-caption');
    if (!cap) return;
    cap.classList.remove('is-glitching');
    void cap.offsetWidth;
    cap.classList.add('is-glitching');
    setTimeout(() => cap.classList.remove('is-glitching'), 460);
  }

  async function showShape(key, { withGlitch = true } = {}) {
    if (!SHAPE_META[key] || key === currentKey) return;
    const prevPts = currentSamplePts;
    currentKey = key;

    const meta = SHAPE_META[key];
    const kickerEl = document.getElementById('heroShapeKicker');
    const titleEl = document.getElementById('heroShapeTitle');
    if (kickerEl) kickerEl.textContent = meta.kicker;
    if (titleEl) titleEl.textContent = meta.title;

    document.querySelectorAll('#heroMorphPills .morph-pill').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.shape === key);
    });

    if (withGlitch) {
      noteGlitch.trigger(prevPts);
      triggerCaptionGlitch();
    }

    try {
      const cached = await loadNormalizedGLB(key);
      if (currentKey !== key) return;

      const swapNow = () => {
        if (currentKey !== key) return;
        if (currentModel) modelHolder.remove(currentModel);
        currentModel = cloneStyledModel(cached, globalAccent, globalSecondary);
        currentModel.rotation.x = meta.rotX || 0.2;
        currentSamplePts = cached.samplePts;
        modelHolder.add(currentModel);
      };

      if (swapTimeout) clearTimeout(swapTimeout);
      if (withGlitch) {
        swapTimeout = setTimeout(swapNow, 150);
      } else {
        swapNow();
      }
    } catch (err) {
      console.error('Error cargando modelo GLB:', key, err);
    }
  }

  function updateColors(accentHex, secHex) {
    accentLight.color.set(accentHex);
    secLight.color.set(secHex);
    ringMat.color.set(accentHex);
    noteGlitch.rebuildTextures(accentHex, secHex);
    recolorModel(currentModel, accentHex, secHex);
  }

  function restartAutoCycle() {
    if (autoTimer) clearInterval(autoTimer);
    autoTimer = setInterval(() => {
      if (document.hidden) return;
      const idx = SHAPE_ORDER.indexOf(currentKey || 'vinyl');
      showShape(SHAPE_ORDER[(idx + 1) % SHAPE_ORDER.length], { withGlitch: true });
    }, 5200);
  }

  document.querySelectorAll('#heroMorphPills .morph-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      showShape(btn.dataset.shape, { withGlitch: true });
      restartAutoCycle();
    });
  });

  window.addEventListener('pointermove', (e) => {
    pointerX = (e.clientX / window.innerWidth) * 2 - 1;
    pointerY = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });

  wrap.addEventListener('pointerdown', (e) => {
    isDragging = true;
    lastClientX = e.clientX;
    lastClientY = e.clientY;
  });
  window.addEventListener('pointerup', () => { isDragging = false; });
  window.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    dragRotY += (e.clientX - lastClientX) * 0.01;
    dragRotX += (e.clientY - lastClientY) * 0.006;
    dragRotX = Math.max(-0.85, Math.min(0.85, dragRotX));
    lastClientX = e.clientX;
    lastClientY = e.clientY;
  });

  window.addEventListener('resize', () => {
    if (!wrap.clientWidth || !wrap.clientHeight) return;
    camera.aspect = wrap.clientWidth / wrap.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(wrap.clientWidth, wrap.clientHeight);
  });

  // Preload all 5 GLB models in background for instant glitch-morphing
  SHAPE_ORDER.forEach((k) => loadNormalizedGLB(k).catch(() => {}));
  showShape('vinyl', { withGlitch: false });
  restartAutoCycle();

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (document.hidden) return;
    const t = clock.elapsedTime;

    noteGlitch.update(dt, modelHolder);

    stageGroup.rotation.y = t * 0.38 + pointerX * 0.45 + dragRotY;
    stageGroup.rotation.x = pointerY * 0.25 + dragRotX;
    modelHolder.position.y += Math.sin(t * 1.8) * 0.0025;
    ringMesh.rotation.y = -t * 0.45;

    renderer.render(scene, camera);
  }
  animate();

  return { showShape, updateColors };
}

/* =========================================================
   Rotatable 3D Configurator (Console + Sculta .glb + Note Glitch)
   ========================================================= */
function initConfigurator3D() {
  const wrap = document.getElementById('config3dWrap');
  if (!wrap) return null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, wrap.clientWidth / wrap.clientHeight, 0.1, 100);
  camera.position.set(0, 0.9, 5.8);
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

  // RokoPay 3D Stage Pedestal + TV Frame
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

  const noteGlitch = new MusicalNoteGlitchSystem(rig, activeAccent, activeSec);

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
        currentModel = cloneStyledModel(cached, activeAccent, activeSec);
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
      summaryEl.textContent = `Giro: ${selectedVenue} · Tema: ${selectedPresetName} · Dots Reactivos ON`;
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
      noteGlitch.rebuildTextures(activeAccent, activeSec);
      recolorModel(currentModel, activeAccent, activeSec);
      noteGlitch.trigger(currentPts);

      if (heroCtrl) heroCtrl.updateColors(activeAccent, activeSec);
      syncSummary();
    });
  });

  // 360 Drag Rotation
  let dragging = false;
  let rotY = -0.35;
  let rotX = 0.08;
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
    rotY += (e.clientX - lastX) * 0.01;
    rotX += (e.clientY - lastY) * 0.006;
    rotX = Math.max(-0.65, Math.min(0.65, rotX));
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
    if (!dragging) rotY += 0.0045;

    noteGlitch.update(dt, modelHolder);
    rig.rotation.y += (rotY - rig.rotation.y) * 0.12;
    rig.rotation.x += (rotX - rig.rotation.x) * 0.12;
    renderer.render(scene, camera);
  }
  animate();
  return { setVenueShape };
}

/* =========================================================
   Pinned Scroll Sequence Controller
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
   Six-Part Teardown Interactive Stack
   ========================================================= */
function initTeardown() {
  const layers = Array.from(document.querySelectorAll('#teardownSvg .td-layer'));
  const cards = Array.from(document.querySelectorAll('#teardownGrid .teardown-card'));
  const readout = document.getElementById('teardownReadout');
  const labels = [
    '01 · PWA MÓVIL & BUSCADOR YOUTUBE',
    '02 · MOTOR CODI QR + PUSH (PEY API)',
    '03 · WEBHOOKS HMAC & IDEMPOTENCIA',
    '04 · COLA VIP EN TIEMPO REAL (WEBSOCKETS)',
    '05 · PANTALLA TV & WATCHDOG CONTINUO',
    '06 · PERSISTENCIA MULTI-SALA (NEON POSTGRESQL)'
  ];

  function activate(idx) {
    layers.forEach((l) => l.classList.toggle('is-active', Number(l.dataset.layer) === idx));
    cards.forEach((c) => c.classList.toggle('is-active', Number(c.dataset.layer) === idx));
    if (readout && labels[idx]) readout.textContent = `CAPA ACTIVA: ${labels[idx]}`;
  }

  layers.forEach((l) => {
    const idx = Number(l.dataset.layer);
    l.addEventListener('mouseenter', () => activate(idx));
    l.addEventListener('click', () => activate(idx));
  });
  cards.forEach((c) => {
    const idx = Number(c.dataset.layer);
    c.addEventListener('mouseenter', () => activate(idx));
    c.addEventListener('click', () => activate(idx));
  });
}

/* =========================================================
   Cursor-Reactive Dot-Matrix Background Canvas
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
          if (d2 < 26000) {
            const d = Math.sqrt(d2);
            const t = 1 - d / 161;
            const s = t * t * (3 - 2 * t);
            rad += s * 2.1;
            mix = s;
            if (d > 0.1) {
              x += (dx / d) * s * 6;
              y += (dy / d) * s * 6;
            }
          }
        }
        ctx.fillStyle = mix > 0.05
          ? `rgba(${a.r}, ${a.g}, ${a.b}, ${0.15 + mix * 0.78})`
          : 'rgba(245, 245, 247, 0.14)';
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
  initTeardown();
  loadLiveMetrics();
});
