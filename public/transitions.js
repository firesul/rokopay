(function () {
  const STYLE_ID = 'roko-page-transitions-css';
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      @view-transition { navigation: auto; }
      ::view-transition-old(root) { animation: rokoFadeOut 220ms cubic-bezier(0.22, 1, 0.36, 1) both; }
      ::view-transition-new(root) { animation: rokoFadeIn 280ms cubic-bezier(0.22, 1, 0.36, 1) both; }
      @keyframes rokoFadeOut { from { opacity: 1; transform: scale(1); } to { opacity: 0; transform: scale(0.985); } }
      @keyframes rokoFadeIn { from { opacity: 0; transform: translateY(10px) scale(0.99); } to { opacity: 1; transform: translateY(0) scale(1); } }

      #rokoTransitionCurtain {
        position: fixed;
        inset: 0;
        z-index: 99999;
        display: flex;
        align-items: center;
        justify-content: center;
        background:
          radial-gradient(rgba(255, 90, 31, 0.2) 1.2px, transparent 1.2px) 0 0 / 22px 22px,
          var(--bg, #08080c);
        opacity: 0;
        pointer-events: none;
        transform: translateY(14px);
        transition: opacity 230ms cubic-bezier(0.22, 1, 0.36, 1), transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
      }

      #rokoTransitionCurtain.is-entering {
        opacity: 1;
        transform: translateY(0);
        pointer-events: auto;
      }

      #rokoTransitionCurtain.is-leaving {
        opacity: 0;
        transform: translateY(-10px);
        pointer-events: none;
      }

      .roko-tc-badge {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        padding: 12px 20px;
        border-radius: 999px;
        background: rgba(17, 17, 24, 0.92);
        border: 1px solid rgba(255, 255, 255, 0.16);
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6);
        font-family: "Zen Dots", sans-serif;
        font-size: 1rem;
        color: #f5f5f7;
      }

      .roko-tc-disc {
        width: 22px;
        height: 22px;
        animation: rokoTcSpin 0.9s linear infinite;
      }

      @keyframes rokoTcSpin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }

      body.roko-page-enter {
        animation: rokoPageReveal 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }

      @keyframes rokoPageReveal {
        from { opacity: 0; transform: translateY(8px); }
        to { opacity: 1; transform: translateY(0); }
      }

      @media (prefers-reduced-motion: reduce) {
        #rokoTransitionCurtain, body.roko-page-enter {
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
      <div class="roko-tc-badge">
        <svg class="roko-tc-disc" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="10.5" fill="#18181f" stroke="#f5f5f7" stroke-width="1.6"/>
          <circle cx="12" cy="12" r="7.2" stroke="rgba(255,255,255,0.28)" stroke-width="1"/>
          <circle cx="12" cy="12" r="4.6" fill="var(--accent, #ff5a1f)"/>
          <circle cx="12" cy="12" r="1.5" fill="#0a0a0c"/>
        </svg>
        <span>RokoPay</span>
      </div>
    `;
    document.body.appendChild(curtain);
    return curtain;
  }

  function clearCurtain() {
    if (!curtain) return;
    curtain.classList.remove('is-entering');
    curtain.classList.add('is-leaving');
  }

  // Smooth page entrance reveal
  document.addEventListener('DOMContentLoaded', () => {
    document.body.classList.add('roko-page-enter');
    setTimeout(() => document.body.classList.remove('roko-page-enter'), 380);
    ensureCurtain();
  });

  // Never stay stuck when user navigates back/forward (bfcache)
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
    const el = ensureCurtain();
    el.classList.remove('is-leaving');
    void el.offsetWidth;
    el.classList.add('is-entering');

    setTimeout(() => {
      window.location.href = url.href;
    }, 210);
  });
})();
