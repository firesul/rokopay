(function () {
  const PRESETS = [
    {
      id: 'rokopay',
      name: 'RokoPay Hi-Fi',
      desc: 'Carbón mate, naranja hardware y matriz de dots.',
      bg: '#0a0a0c',
      surface: '#131316',
      accent: '#ff5a1f',
      secondary: '#10b981',
      text: '#f5f5f7',
      bgStyle: 'dots-reactive',
      dotDensity: 'normal'
    },
    {
      id: 'neon-bar',
      name: 'Neón Bar',
      desc: 'Noche eléctrica magenta y cian para antros y bares.',
      bg: '#07060f',
      surface: '#121024',
      accent: '#ff2e93',
      secondary: '#00e5ff',
      text: '#f8f7ff',
      bgStyle: 'dots-reactive',
      dotDensity: 'vivid'
    },
    {
      id: 'cafe-hifi',
      name: 'Café Vinilo',
      desc: 'Tonos espresso y vinilos giratorios al clic.',
      bg: '#14100d',
      surface: '#1f1914',
      accent: '#e89142',
      secondary: '#52c495',
      text: '#f5ede4',
      bgStyle: 'vinyl-reactive',
      dotDensity: 'normal'
    },
    {
      id: 'gym-volt',
      name: 'Gym Pulso',
      desc: 'Voltio neón y retícula de pulso para entrenamiento.',
      bg: '#090b08',
      surface: '#131811',
      accent: '#b4ff29',
      secondary: '#00e096',
      text: '#f4f9ee',
      bgStyle: 'pulse-grid',
      dotDensity: 'vivid'
    },
    {
      id: 'fosforo',
      name: 'Terminal Fósforo',
      desc: 'Verde fósforo CRT con matriz técnica.',
      bg: '#050a06',
      surface: '#0a150c',
      accent: '#22ff66',
      secondary: '#6effa8',
      text: '#dcffe8',
      bgStyle: 'pulse-grid',
      dotDensity: 'normal'
    },
    {
      id: 'cobalto',
      name: 'Cobalto Studio',
      desc: 'Azul abismo, cobalto vivo y acento carmesí.',
      bg: '#060914',
      surface: '#0e1428',
      accent: '#4d7cff',
      secondary: '#ff4d6a',
      text: '#f5f7ff',
      bgStyle: 'dots-reactive',
      dotDensity: 'normal'
    },
    {
      id: 'bistro',
      name: 'Bistró Lounge',
      desc: 'Borgoña oscuro con notas musicales interactivas.',
      bg: '#12090c',
      surface: '#1f1116',
      accent: '#f43f5e',
      secondary: '#f59e0b',
      text: '#fdf2f4',
      bgStyle: 'notes-reactive',
      dotDensity: 'normal'
    },
    {
      id: 'papel',
      name: 'Papel Claro',
      desc: 'Editorial claro, limpio y de alto contraste.',
      bg: '#f4f2ec',
      surface: '#ffffff',
      accent: '#ff4f14',
      secondary: '#059669',
      text: '#141418',
      bgStyle: 'dots-reactive',
      dotDensity: 'normal'
    }
  ];

  const DEFAULT_THEME = { ...PRESETS[0], preset: 'rokopay' };

  let activeTheme = { ...DEFAULT_THEME };
  let committedTheme = { ...DEFAULT_THEME };
  let editorOpen = false;
  let editorEl = null;

  function detectRoomSlug() {
    const m = window.location.pathname.match(/^\/s\/([a-z0-9-]+)(?:\/|$)/i);
    return m ? m[1].toLowerCase() : 'astralx';
  }

  function hexToRgb(hex) {
    const clean = String(hex || '#000000').replace('#', '');
    if (clean.length !== 6) return { r: 10, g: 10, b: 12 };
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16)
    };
  }

  function rgbToHex(r, g, b) {
    const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
    return (
      '#' +
      [clamp(r), clamp(g), clamp(b)]
        .map((x) => x.toString(16).padStart(2, '0'))
        .join('')
    );
  }

  function mixHex(hexA, hexB, weight) {
    const a = hexToRgb(hexA);
    const b = hexToRgb(hexB);
    return rgbToHex(
      a.r + (b.r - a.r) * weight,
      a.g + (b.g - a.g) * weight,
      a.b + (b.b - a.b) * weight
    );
  }

  function relativeLuminance(hex) {
    const { r, g, b } = hexToRgb(hex);
    const toLin = (c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
  }

  function contrastRatio(hex1, hex2) {
    const l1 = relativeLuminance(hex1);
    const l2 = relativeLuminance(hex2);
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
  }

  function rgba(hex, alpha) {
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function applyTheme(themeObj, { commit = true } = {}) {
    if (!themeObj || typeof themeObj !== 'object') return;
    const merged = {
      ...DEFAULT_THEME,
      ...themeObj
    };
    activeTheme = merged;
    if (commit) committedTheme = { ...merged };

    const root = document.documentElement;
    const isLight = relativeLuminance(merged.bg) > 0.45;
    const accentText = relativeLuminance(merged.accent) > 0.55 ? '#0b0b0f' : '#ffffff';

    const surfaceElevated = isLight
      ? mixHex(merged.surface, '#000000', 0.035)
      : mixHex(merged.surface, '#ffffff', 0.05);
    const surfaceWell = isLight
      ? mixHex(merged.bg, '#000000', 0.04)
      : mixHex(merged.bg, '#000000', 0.25);
    const surfaceHover = isLight
      ? mixHex(merged.surface, '#000000', 0.06)
      : mixHex(merged.surface, '#ffffff', 0.08);

    root.style.setProperty('--bg', merged.bg);
    root.style.setProperty('--surface', merged.surface);
    root.style.setProperty('--surface-elevated', surfaceElevated);
    root.style.setProperty('--surface-well', surfaceWell);
    root.style.setProperty('--surface-hover', surfaceHover);
    root.style.setProperty('--text', merged.text);
    root.style.setProperty('--muted', rgba(merged.text, isLight ? 0.68 : 0.66));
    root.style.setProperty('--muted-dim', rgba(merged.text, isLight ? 0.52 : 0.48));
    root.style.setProperty('--border', isLight ? 'rgba(15, 15, 22, 0.11)' : 'rgba(255, 255, 255, 0.09)');
    root.style.setProperty('--border-strong', isLight ? 'rgba(15, 15, 22, 0.22)' : 'rgba(255, 255, 255, 0.18)');
    root.style.setProperty('--border-subtle', isLight ? 'rgba(15, 15, 22, 0.06)' : 'rgba(255, 255, 255, 0.05)');

    root.style.setProperty('--accent', merged.accent);
    root.style.setProperty('--accent-hover', mixHex(merged.accent, isLight ? '#000000' : '#ffffff', 0.12));
    root.style.setProperty('--accent-soft', rgba(merged.accent, isLight ? 0.13 : 0.14));
    root.style.setProperty('--accent-border', rgba(merged.accent, 0.4));
    root.style.setProperty('--accent-ink', accentText);

    root.style.setProperty('--cyan', merged.secondary);
    root.style.setProperty('--codi-bright', isLight ? mixHex(merged.secondary, '#000000', 0.15) : mixHex(merged.secondary, '#ffffff', 0.2));
    root.style.setProperty('--codi-soft', rgba(merged.secondary, isLight ? 0.13 : 0.14));
    root.style.setProperty('--codi-border', rgba(merged.secondary, 0.36));

    root.dataset.themeMode = isLight ? 'light' : 'dark';
    root.dataset.bgStyle = merged.bgStyle || 'dots-reactive';

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', merged.accent);

    if (dotsCanvas) {
      dotsCanvas.updateTheme(merged, isLight);
    }
  }

  /* =========================================================
     Interactive Dot-Matrix Canvas Engine
     ========================================================= */
  class DotMatrixBackground {
    constructor() {
      this.canvas = document.createElement('canvas');
      this.canvas.id = 'rokoDotsBg';
      this.canvas.setAttribute('aria-hidden', 'true');
      document.body.prepend(this.canvas);
      this.ctx = this.canvas.getContext('2d');
      this.pointer = { x: -9999, y: -9999, active: false };
      this.ripples = [];
      this.vinylAngle = 0;
      this.vinylVelocity = 0;
      this.theme = { ...activeTheme };
      this.isLight = false;
      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.rafId = null;
      this.time = 0;

      this.resize = this.resize.bind(this);
      this.loop = this.loop.bind(this);
      window.addEventListener('resize', this.resize, { passive: true });
      window.addEventListener('pointermove', (e) => {
        this.pointer.x = e.clientX;
        this.pointer.y = e.clientY;
        this.pointer.active = true;
      }, { passive: true });
      window.addEventListener('pointerleave', () => {
        this.pointer.active = false;
      }, { passive: true });
      window.addEventListener('pointerdown', (e) => {
        if (this.theme.bgStyle === 'clean' || this.reducedMotion) return;
        this.ripples.push({ x: e.clientX, y: e.clientY, r: 8, alpha: 1.0 });
        if (this.ripples.length > 6) this.ripples.shift();
        if (this.theme.bgStyle === 'vinyl-reactive') {
          this.vinylVelocity = Math.min(0.28, this.vinylVelocity + 0.14);
        }
      }, { passive: true });

      this.resize();
      this.start();
    }

    updateTheme(theme, isLight) {
      this.theme = { ...theme };
      this.isLight = Boolean(isLight);
      if (this.reducedMotion || this.theme.bgStyle === 'dots-static' || this.theme.bgStyle === 'clean') {
        this.drawFrame();
      }
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = window.innerWidth;
      this.h = window.innerHeight;
      this.canvas.width = Math.floor(this.w * dpr);
      this.canvas.height = Math.floor(this.h * dpr);
      this.canvas.style.width = `${this.w}px`;
      this.canvas.style.height = `${this.h}px`;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.drawFrame();
    }

    start() {
      if (this.rafId) return;
      this.rafId = requestAnimationFrame(this.loop);
    }

    loop(ts) {
      this.time = ts * 0.001;
      if (!document.hidden && this.theme.bgStyle !== 'clean') {
        if (!this.reducedMotion) {
          this.drawFrame();
        }
      }
      this.rafId = requestAnimationFrame(this.loop);
    }

    drawFrame() {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.w, this.h);
      const style = this.theme.bgStyle || 'dots-reactive';
      if (style === 'clean') return;

      const density = this.theme.dotDensity || 'normal';
      const isNotes = style === 'notes-reactive';
      const isVinyl = style === 'vinyl-reactive';
      const spacing = isVinyl
        ? (density === 'vivid' ? 54 : density === 'subtle' ? 82 : 66)
        : isNotes
          ? (density === 'vivid' ? 46 : density === 'subtle' ? 72 : 58)
          : (density === 'vivid' ? 22 : density === 'subtle' ? 32 : 26);
      const baseAlpha = density === 'vivid' ? (this.isLight ? 0.24 : 0.26) : density === 'subtle' ? (this.isLight ? 0.11 : 0.11) : (this.isLight ? 0.17 : 0.17);
      const baseRadius = density === 'vivid' ? 1.45 : 1.15;

      const accentRgb = hexToRgb(this.theme.accent);
      const secRgb = hexToRgb(this.theme.secondary);
      const textRgb = hexToRgb(this.theme.text);

      // Update click ripples & vinyl spin physics
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        this.ripples[i].r += isVinyl || isNotes ? 8.5 : 6.5;
        this.ripples[i].alpha *= 0.945;
        if (this.ripples[i].alpha < 0.03) this.ripples.splice(i, 1);
      }

      if (isVinyl && !this.reducedMotion) {
        this.vinylAngle += this.vinylVelocity;
        this.vinylVelocity *= 0.975;
        if (this.vinylVelocity < 0.0005) this.vinylVelocity = 0;
      }

      const px = this.pointer.x;
      const py = this.pointer.y;
      const reactRadius = isVinyl || isNotes ? 185 : 155;
      const scanY = style === 'pulse-grid' ? ((this.time * 90) % (this.h + 240)) - 120 : -999;
      const noteGlyphs = ['♪', '♫', '♬', '♩'];

      const cols = Math.ceil(this.w / spacing) + 1;
      const rows = Math.ceil(this.h / spacing) + 1;
      const offsetX = (this.w % spacing) * 0.5;
      const offsetY = (this.h % spacing) * 0.5;

      if (isNotes) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
      }

      for (let row = 0; row < rows; row++) {
        const y0 = offsetY + row * spacing;
        const scanDist = style === 'pulse-grid' ? Math.abs(y0 - scanY) : 999;
        const scanBoost = scanDist < 90 ? (1 - scanDist / 90) * 0.45 : 0;

        for (let col = 0; col < cols; col++) {
          let x = offsetX + col * spacing;
          let y = y0;
          let r = baseRadius;
          let accentMix = scanBoost;
          let secMix = 0;

          if (this.pointer.active && !this.reducedMotion) {
            const dx = x - px;
            const dy = y - py;
            const distSq = dx * dx + dy * dy;
            if (distSq < reactRadius * reactRadius) {
              const dist = Math.sqrt(distSq);
              const t = 1 - dist / reactRadius;
              const smooth = t * t * (3 - 2 * t);
              r += smooth * 2.1;
              accentMix = Math.max(accentMix, smooth * 0.92);
              const push = smooth * (isNotes || isVinyl ? 7.5 : 5.5);
              if (dist > 0.001) {
                x += (dx / dist) * push;
                y += (dy / dist) * push;
              }
            }
          }

          if (!this.reducedMotion && this.ripples.length > 0) {
            for (let k = 0; k < this.ripples.length; k++) {
              const rip = this.ripples[k];
              const d = Math.hypot(x - rip.x, y - rip.y);
              const band = Math.abs(d - rip.r);
              const bandW = isVinyl || isNotes ? 58 : 32;
              if (band < bandW) {
                const rt = (1 - band / bandW) * rip.alpha;
                r += rt * 1.9;
                secMix = Math.max(secMix, rt);
              }
            }
          }

          const alpha = secMix > 0.08
            ? Math.min(0.95, baseAlpha + secMix * 0.78)
            : accentMix > 0.06
              ? Math.min(0.95, baseAlpha + accentMix * 0.78)
              : baseAlpha;

          const activeRgb = secMix > 0.08 ? secRgb : accentMix > 0.06 ? accentRgb : textRgb;

          if (isNotes) {
            const glyph = noteGlyphs[(row * 3 + col) % noteGlyphs.length];
            const size = (density === 'vivid' ? 16 : density === 'subtle' ? 12 : 14) + accentMix * 6 + secMix * 9;
            const liftY = -(accentMix * 4 + secMix * 13);
            const tilt = (accentMix * 0.22 + secMix * 0.45) * ((row + col) % 2 === 0 ? 1 : -1);
            ctx.save();
            ctx.translate(x, y + liftY);
            ctx.rotate(tilt);
            ctx.font = `700 ${Math.round(size)}px "Plus Jakarta Sans", "Segoe UI Symbol", sans-serif`;
            ctx.fillStyle = `rgba(${activeRgb.r}, ${activeRgb.g}, ${activeRgb.b}, ${alpha})`;
            ctx.fillText(glyph, 0, 0);
            ctx.restore();
          } else if (isVinyl) {
            const vr = (density === 'vivid' ? 11.5 : density === 'subtle' ? 8.5 : 10) + accentMix * 3 + secMix * 4;
            const localSpin = this.vinylAngle + secMix * 2.8 + accentMix * 0.6 + ((row + col) % 4) * 0.7;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(localSpin);

            // Outer vinyl disc
            ctx.beginPath();
            ctx.arc(0, 0, vr, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${activeRgb.r}, ${activeRgb.g}, ${activeRgb.b}, ${alpha})`;
            ctx.lineWidth = 1.4;
            ctx.stroke();

            // Inner groove arc (makes spin clearly visible)
            ctx.beginPath();
            ctx.arc(0, 0, vr * 0.68, 0.2, Math.PI * 0.85);
            ctx.strokeStyle = `rgba(${activeRgb.r}, ${activeRgb.g}, ${activeRgb.b}, ${Math.min(1, alpha + 0.18)})`;
            ctx.lineWidth = 1.1;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(0, 0, vr * 0.68, Math.PI + 0.2, Math.PI * 1.85);
            ctx.stroke();

            // Center label in accent/secondary
            const lblRgb = secMix > 0.08 ? secRgb : accentRgb;
            ctx.beginPath();
            ctx.arc(0, 0, vr * 0.34, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${lblRgb.r}, ${lblRgb.g}, ${lblRgb.b}, ${Math.min(0.95, alpha + 0.22)})`;
            ctx.fill();

            // Spindle dot
            ctx.beginPath();
            ctx.arc(0, 0, 1.2, 0, Math.PI * 2);
            ctx.fillStyle = this.theme.bg;
            ctx.fill();

            ctx.restore();
          } else {
            ctx.fillStyle = `rgba(${activeRgb.r}, ${activeRgb.g}, ${activeRgb.b}, ${alpha})`;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
  }

  let dotsCanvas = null;

  /* =========================================================
     Theme Studio Modal / Drawer (Shortcut: E)
     ========================================================= */
  function buildEditor() {
    if (editorEl) return editorEl;

    const wrap = document.createElement('div');
    wrap.id = 'rokoThemeStudio';
    wrap.className = 'theme-studio-backdrop';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', 'Personalizar estilo de sala');

    const slug = detectRoomSlug();
    const savedPin = sessionStorage.getItem('rokopay_pin_' + slug) || '';

    wrap.innerHTML = `
      <div class="theme-studio-panel">
        <div class="theme-studio-head">
          <div>
            <div class="theme-studio-kicker">ESTUDIO VISUAL · SALA /S/${slug.toUpperCase()}</div>
            <h2 class="theme-studio-title">Personaliza tu Sala en Vivo</h2>
          </div>
          <button type="button" class="btn btn-ghost btn-compact" id="tsCloseBtn" aria-label="Cerrar">ESC ✕</button>
        </div>

        <p class="theme-studio-sub">
          Elige una paleta o ajusta los colores y el fondo de dots. Al guardar con tu PIN de dueño, el cambio se sincroniza al instante en la pantalla TV y en todos los celulares de la sala.
        </p>

        <div class="ts-section-label">Paletas listas</div>
        <div class="ts-presets-grid" id="tsPresetsGrid">
          ${PRESETS.map((p) => `
            <button type="button" class="ts-preset-card" data-preset="${p.id}">
              <div class="ts-swatches">
                <span style="background:${p.bg}"></span>
                <span style="background:${p.surface}"></span>
                <span style="background:${p.accent}"></span>
                <span style="background:${p.secondary}"></span>
              </div>
              <div class="ts-preset-name">${p.name}</div>
              <div class="ts-preset-desc">${p.desc}</div>
            </button>
          `).join('')}
        </div>

        <div class="ts-controls-grid">
          <div>
            <div class="ts-section-label">Colores personalizados</div>
            <div class="ts-color-grid">
              <label class="ts-color-chip">
                <span>Fondo</span>
                <input type="color" id="tsColorBg" />
              </label>
              <label class="ts-color-chip">
                <span>Panel</span>
                <input type="color" id="tsColorSurface" />
              </label>
              <label class="ts-color-chip">
                <span>Acento</span>
                <input type="color" id="tsColorAccent" />
              </label>
              <label class="ts-color-chip">
                <span>Secundario</span>
                <input type="color" id="tsColorSecondary" />
              </label>
              <label class="ts-color-chip">
                <span>Texto</span>
                <input type="color" id="tsColorText" />
              </label>
            </div>
          </div>

          <div>
            <div class="ts-section-label">Fondo &amp; Dots</div>
            <div class="ts-bg-options">
              <select id="tsBgStyle" class="input">
                <option value="dots-reactive">Dots reactivos al cursor</option>
                <option value="notes-reactive">Notas musicales interactivas</option>
                <option value="vinyl-reactive">Vinilos giratorios al clic</option>
                <option value="pulse-grid">Matriz con pulso escáner</option>
                <option value="clean">Limpio sin fondo</option>
              </select>
              <select id="tsDotDensity" class="input">
                <option value="subtle">Densidad: Sutil</option>
                <option value="normal">Densidad: Normal</option>
                <option value="vivid">Densidad: Intensa</option>
              </select>
            </div>
            <div class="ts-contrast-box" id="tsContrastBox">Contraste texto/panel: --</div>
          </div>
        </div>

        <div class="ts-footer">
          <div class="ts-pin-wrap">
            <label for="tsPinInput">PIN de dueño</label>
            <input id="tsPinInput" class="input ts-pin-input" type="password" inputmode="numeric" maxlength="8" placeholder="Ej. 1234" value="${savedPin}" />
          </div>
          <div class="ts-actions">
            <button type="button" class="btn btn-ghost" id="tsResetBtn">Restablecer</button>
            <button type="button" class="btn btn-primary" id="tsSaveBtn">Aplicar a toda la sala</button>
          </div>
        </div>
        <div class="ts-feedback" id="tsFeedback" role="status" aria-live="polite"></div>
      </div>
    `;

    document.body.appendChild(wrap);
    editorEl = wrap;

    const feedbackEl = wrap.querySelector('#tsFeedback');
    const bgIn = wrap.querySelector('#tsColorBg');
    const surfIn = wrap.querySelector('#tsColorSurface');
    const accIn = wrap.querySelector('#tsColorAccent');
    const secIn = wrap.querySelector('#tsColorSecondary');
    const txtIn = wrap.querySelector('#tsColorText');
    const bgStyleSel = wrap.querySelector('#tsBgStyle');
    const densitySel = wrap.querySelector('#tsDotDensity');
    const contrastBox = wrap.querySelector('#tsContrastBox');
    const pinInput = wrap.querySelector('#tsPinInput');

    function syncInputsFrom(t) {
      bgIn.value = t.bg;
      surfIn.value = t.surface;
      accIn.value = t.accent;
      secIn.value = t.secondary;
      txtIn.value = t.text;
      bgStyleSel.value = t.bgStyle || 'dots-reactive';
      densitySel.value = t.dotDensity || 'normal';

      wrap.querySelectorAll('.ts-preset-card').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.preset === t.preset);
      });

      const ratio = contrastRatio(t.text, t.surface);
      const ok = ratio >= 4.5;
      contrastBox.innerHTML = `Contraste WCAG (texto/panel): <strong style="color:${ok ? 'var(--codi-bright)' : 'var(--danger-text)'}">${ratio.toFixed(1)}:1 ${ok ? '✓ AA' : '⚠ Bajo'}</strong>`;
    }

    function readDraft() {
      return {
        preset: activeTheme.preset || 'custom',
        bg: bgIn.value,
        surface: surfIn.value,
        accent: accIn.value,
        secondary: secIn.value,
        text: txtIn.value,
        bgStyle: bgStyleSel.value,
        dotDensity: densitySel.value
      };
    }

    function previewDraft(overridePreset) {
      const draft = readDraft();
      if (overridePreset) draft.preset = overridePreset;
      applyTheme(draft, { commit: false });
      syncInputsFrom(activeTheme);
    }

    wrap.querySelectorAll('.ts-preset-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS.find((x) => x.id === btn.dataset.preset);
        if (!p) return;
        applyTheme({ ...p, preset: p.id }, { commit: false });
        syncInputsFrom(activeTheme);
        feedbackEl.textContent = `Vista previa: ${p.name} (guarda para aplicarlo a todos en la sala)`;
        feedbackEl.className = 'ts-feedback';
      });
    });

    [bgIn, surfIn, accIn, secIn, txtIn, bgStyleSel, densitySel].forEach((el) => {
      el.addEventListener('input', () => previewDraft('custom'));
      el.addEventListener('change', () => previewDraft('custom'));
    });

    wrap.querySelector('#tsCloseBtn').addEventListener('click', () => closeEditor(true));
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) closeEditor(true);
    });

    wrap.querySelector('#tsResetBtn').addEventListener('click', () => {
      applyTheme({ ...DEFAULT_THEME }, { commit: false });
      syncInputsFrom(activeTheme);
      feedbackEl.textContent = 'Restablecido a RokoPay Hi-Fi (falta guardar para sincronizar).';
      feedbackEl.className = 'ts-feedback';
    });

    wrap.querySelector('#tsSaveBtn').addEventListener('click', async () => {
      const currentSlug = detectRoomSlug();
      const pin = pinInput.value.trim();
      const adminToken = sessionStorage.getItem('rokopay_admin_token_' + currentSlug) || '';
      if (!pin && !adminToken) {
        feedbackEl.textContent = 'Ingresa el PIN de dueño para guardar el estilo de toda la sala (en AstralX es 1234).';
        feedbackEl.className = 'ts-feedback is-error';
        pinInput.focus();
        return;
      }

      const saveBtn = wrap.querySelector('#tsSaveBtn');
      saveBtn.disabled = true;
      saveBtn.textContent = 'Sincronizando...';
      feedbackEl.textContent = '';

      try {
        const headers = { 'Content-Type': 'application/json' };
        if (adminToken) headers['x-admin-token'] = adminToken;
        if (pin) headers['x-admin-pin'] = pin;

        const res = await fetch(`/api/rooms/${encodeURIComponent(currentSlug)}/theme`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ theme: activeTheme })
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 && (data.code === 'SESSION_EXPIRED' || data.code === 'SESSION_REPLACED')) {
          sessionStorage.removeItem('rokopay_admin_token_' + currentSlug);
          sessionStorage.removeItem('rokopay_admin_sid_' + currentSlug);
        }
        if (!res.ok) {
          throw new Error(data.error || 'No se pudo guardar el tema');
        }
        if (pin) sessionStorage.setItem('rokopay_pin_' + currentSlug, pin);
        applyTheme(data.theme, { commit: true });
        feedbackEl.textContent = '✔ Estilo guardado en Neon y sincronizado en vivo con toda la sala.';
        feedbackEl.className = 'ts-feedback is-ok';
        setTimeout(() => closeEditor(false), 950);
      } catch (err) {
        feedbackEl.textContent = err.message || 'Error al guardar el tema';
        feedbackEl.className = 'ts-feedback is-error';
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Aplicar a toda la sala';
      }
    });

    wrap._syncInputs = syncInputsFrom;
    return wrap;
  }

  function openEditor() {
    const el = buildEditor();
    const slug = detectRoomSlug();
    const pinInput = el.querySelector('#tsPinInput');
    if (pinInput && !pinInput.value) {
      pinInput.value = sessionStorage.getItem('rokopay_pin_' + slug) || '';
    }
    el._syncInputs(activeTheme);
    el.querySelector('#tsFeedback').textContent = '';
    el.classList.add('is-open');
    editorOpen = true;
  }

  function closeEditor(revertUnsaved = true) {
    if (!editorEl) return;
    editorEl.classList.remove('is-open');
    editorOpen = false;
    if (revertUnsaved) {
      applyTheme(committedTheme, { commit: true });
    }
  }

  function isTypingTarget(el) {
    if (!el) return false;
    const tag = (el.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
  }

  function init() {
    dotsCanvas = new DotMatrixBackground();
    applyTheme(activeTheme, { commit: true });

    // Only register shortcut E on room/screen/admin pages (not landing page)
    const enableShortcut = document.body.dataset.themeStudio !== 'off';
    if (enableShortcut) {
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && editorOpen) {
          e.preventDefault();
          closeEditor(true);
          return;
        }
        if (
          (e.key === 'e' || e.key === 'E') &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          !isTypingTarget(document.activeElement)
        ) {
          e.preventDefault();
          if (editorOpen) closeEditor(true);
          else openEditor();
        }
      });
    }
  }

  window.RokoTheme = {
    PRESETS,
    DEFAULT_THEME,
    apply: (theme) => applyTheme(theme, { commit: true }),
    preview: (theme) => applyTheme(theme, { commit: false }),
    openEditor,
    closeEditor,
    getCurrent: () => ({ ...activeTheme })
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
