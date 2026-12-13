(function () {
  const STYLE_ID = 'roko-page-transitions-css';
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      @view-transition { navigation: auto; }
      ::view-transition-old(root) { animation: rokoFadeOut 220ms cubic-bezier(0.22, 1, 0.36, 1) both; }
      ::view-transition-new(root) { animation: rokoFadeIn 300ms cubic-bezier(0.22, 1, 0.36, 1) both; }
      @keyframes rokoFadeOut { from { opacity: 1; transform: scale(1); } to { opacity: 0; transform: scale(0.985); } }
      @keyframes rokoFadeIn { from { opacity: 0; transform: translateY(10px) scale(0.99); } to { opacity: 1; transform: translateY(0) scale(1); } }

      #rokoTransitionCurtain {
        position: fixed;
        inset: 0;
        z-index: 99999;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        background:
          radial-gradient(circle at 50% 50%, rgba(255, 90, 31, 0.14), transparent 58%),
          radial-gradient(rgba(255, 255, 255, 0.14) 1.2px, transparent 1.2px) 0 0 / 24px 24px,
          var(--bg, #08080c);
        opacity: 0;
        pointer-events: none;
        transform: scale(1.02);
        transition: opacity 220ms cubic-bezier(0.22, 1, 0.36, 1), transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
      }

      #rokoTransitionCurtain.is-entering {
        opacity: 1;
        transform: scale(1);
        pointer-events: auto;
      }

      #rokoTransitionCurtain.is-leaving {
        opacity: 0;
        transform: scale(0.98);
        pointer-events: none;
      }

      .roko-tc-stage {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: clamp(14px, 3vw, 28px);
        flex-wrap: wrap;
        padding: clamp(20px, 3.5vw, 32px) clamp(28px, 5vw, 48px);
        border-radius: 26px;
        background: rgba(14, 14, 20, 0.94);
        border: 1px solid rgba(255, 255, 255, 0.16);
        box-shadow: 0 32px 90px rgba(0, 0, 0, 0.72);
      }

      .roko-tc-brand {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        font-family: "Zen Dots", sans-serif;
        font-size: clamp(1.55rem, 3.8vw, 2.5rem);
        color: #f7f7fa;
        line-height: 1;
      }

      .roko-tc-disc {
        width: 0.96em;
        height: 0.96em;
        margin: 0 1px;
        animation: rokoTcSpin 0.85s linear infinite;
      }

      @keyframes rokoTcSpin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }

      .roko-tc-x {
        font-family: "JetBrains Mono", monospace;
        font-size: clamp(1.2rem, 2.8vw, 1.9rem);
        font-weight: 700;
        color: rgba(255, 255, 255, 0.42);
      }

      /* Official CoDi Animated Logo (dot in 'o' -> sweeping arc over 'D' -> dot on 'i') */
      .roko-tc-codi {
        height: clamp(2.1rem, 4.8vw, 3.3rem);
        width: auto;
        display: block;
      }

      .roko-tc-codi .codi-arc-path {
        stroke-dasharray: 120;
        stroke-dashoffset: 120;
      }

      .roko-tc-codi .codi-dot-o,
      .roko-tc-codi .codi-dot-i {
        transform-box: fill-box;
        transform-origin: center;
        transform: scale(0);
      }

      #rokoTransitionCurtain.is-entering .codi-dot-o {
        animation: rokoCodiPop 220ms cubic-bezier(0.34, 1.56, 0.64, 1) 40ms forwards;
      }

      #rokoTransitionCurtain.is-entering .codi-arc-path {
        animation: rokoCodiArcDraw 340ms cubic-bezier(0.22, 1, 0.36, 1) 90ms forwards;
      }

      #rokoTransitionCurtain.is-entering .codi-dot-i {
        animation: rokoCodiPop 240ms cubic-bezier(0.34, 1.56, 0.64, 1) 310ms forwards;
      }

      @keyframes rokoCodiPop {
        0% { transform: scale(0); }
        70% { transform: scale(1.32); }
        100% { transform: scale(1); }
      }

      @keyframes rokoCodiArcDraw {
        from { stroke-dashoffset: 120; }
        to { stroke-dashoffset: 0; }
      }

      body.roko-page-enter {
        animation: rokoPageReveal 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }

      @keyframes rokoPageReveal {
        from { opacity: 0; transform: translateY(8px); }
        to { opacity: 1; transform: translateY(0); }
      }

      @media (prefers-reduced-motion: reduce) {
        #rokoTransitionCurtain, body.roko-page-enter, .roko-tc-disc,
        .codi-arc-path, .codi-dot-o, .codi-dot-i {
          animation: none !important;
          transition: none !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return;

  let curtain = null;
  function ensureCurtain() {
    if (curtain) return curtain;
    curtain = document.createElement('div');
    curtain.id = 'rokoTransitionCurtain';
    curtain.setAttribute('aria-hidden', 'true');
    curtain.innerHTML = `
      <div class="roko-tc-stage">
        <div class="roko-tc-brand">
          <span>R</span>
          <svg class="roko-tc-disc" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="10.5" fill="#18181f" stroke="#f7f7fa" stroke-width="1.6"/>
            <circle cx="12" cy="12" r="7.2" stroke="rgba(255,255,255,0.28)" stroke-width="1"/>
            <circle cx="12" cy="12" r="4.6" fill="var(--accent, #ff5a1f)"/>
            <circle cx="12" cy="12" r="1.5" fill="#0a0a0c"/>
            <path d="M12 3.2 A8.8 8.8 0 0 1 18.8 7" stroke="rgba(255,255,255,0.52)" stroke-width="1.1" stroke-linecap="round"/>
          </svg>
          <span>koPay</span>
        </div>
        <span class="roko-tc-x">×</span>
        <svg class="roko-tc-codi" viewBox="0 0 184 86" fill="none" role="img" aria-label="CoDi">
          <path d="M47 41.5 A19 19 0 1 0 47 64.5" stroke="#ffffff" stroke-width="11"/>
          <circle cx="76" cy="54" r="16" stroke="#ffffff" stroke-width="10.5"/>
          <path d="M107 32 H120 C134 32 142 40.5 142 53 C142 65.5 134 74 120 74 H107 Z" stroke="#ffffff" stroke-width="10.5"/>
          <rect x="155" y="40" width="11.5" height="39" rx="1" fill="#ffffff"/>
          <circle class="codi-dot-o" cx="76" cy="54" r="7.8" fill="#10b981"/>
          <path class="codi-arc-path" d="M76 54 C80 14 134 6 160.5 29" stroke="#10b981" stroke-width="8" stroke-linecap="round"/>
          <circle class="codi-dot-i" cx="160.5" cy="29" r="7.8" fill="#10b981"/>
        </svg>
      </div>
    `;
    document.body.appendChild(curtain);
    return curtain;
  }

  let isNavigating = false;
  let navTimer = null;
  let safetyTimer = null;

  function clearCurtain() {
    isNavigating = false;
    if (navTimer) {
      clearTimeout(navTimer);
      navTimer = null;
    }
    if (safetyTimer) {
      clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    if (!curtain) return;
    curtain.classList.remove('is-entering');
    curtain.classList.add('is-leaving');
  }

  function initTransitionReady() {
    document.body.classList.add('roko-page-enter');
    setTimeout(() => document.body.classList.remove('roko-page-enter'), 380);
    ensureCurtain();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTransitionReady);
  } else {
    initTransitionReady();
  }

  window.addEventListener('pageshow', clearCurtain);

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target.closest('a[href]');
    if (!link) return;
    if (link.target && link.target !== '_self') return;
    if (link.hasAttribute('download')) return;

    const href = link.getAttribute('href') || '';
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) return;

    let url;
    try {
      url = new URL(link.href, window.location.href);
    } catch (_) {
      return;
    }

    if (url.origin !== window.location.origin) return;
    if (url.pathname === window.location.pathname && url.search === window.location.search) return;

    e.preventDefault();
    if (isNavigating) return;
    isNavigating = true;

    const el = ensureCurtain();
    el.classList.remove('is-leaving', 'is-entering');
    void el.offsetWidth;
    el.classList.add('is-entering');

    if (navTimer) clearTimeout(navTimer);
    if (safetyTimer) clearTimeout(safetyTimer);

    safetyTimer = setTimeout(() => {
      clearCurtain();
    }, 3500);

    navTimer = setTimeout(() => {
      navTimer = null;
      window.location.href = url.href;
    }, 460);
  });
})();
