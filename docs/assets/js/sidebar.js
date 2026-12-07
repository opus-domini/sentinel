/* Faber Docsify sidebar overflow popover tooltip, bare /adr canonicalization & nested route title sync */
(function () {
  let tooltip = null;
  let activeLink = null;

  function canonicalizeBareAdrHash() {
    const hash = window.location.hash || '';
    const match = hash.match(/^#\/adr(\?.*)?$/);
    if (!match) return false;

    const nextHash = '#/adr/' + (match[1] || '');
    if (window.history && typeof window.history.replaceState === 'function') {
      const nextUrl = window.location.pathname + window.location.search + nextHash;
      window.history.replaceState(null, '', nextUrl);
    } else {
      window.location.hash = nextHash;
    }
    return true;
  }

  // Canonicalize before Docsify initializes and before Docsify's hashchange handler runs.
  canonicalizeBareAdrHash();
  window.addEventListener('hashchange', canonicalizeBareAdrHash);

  function ensureTooltip() {
    if (tooltip) return tooltip;
    tooltip = document.createElement('div');
    tooltip.className = 'sidebar-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.setAttribute('aria-hidden', 'true');
    document.body.appendChild(tooltip);
    return tooltip;
  }

  function getLabel(link) {
    if (!link.dataset.fullTitle) {
      const nativeTitle = link.getAttribute('title');
      link.dataset.fullTitle = (nativeTitle || link.textContent || '').trim();
    }
    if (link.hasAttribute('title')) {
      link.removeAttribute('title');
    }
    return link.dataset.fullTitle;
  }

  function isTruncated(link) {
    return link.scrollWidth > link.clientWidth + 1;
  }

  function showFor(link) {
    const text = getLabel(link);
    if (!text || !isTruncated(link)) {
      hide();
      return;
    }

    const tip = ensureTooltip();
    activeLink = link;
    tip.textContent = text;
    tip.classList.remove('is-visible');
    tip.style.left = '-9999px';
    tip.style.top = '-9999px';
    tip.setAttribute('aria-hidden', 'false');

    const linkRect = link.getBoundingClientRect();
    const sidebar = link.closest('.sidebar');
    const sidebarRight = sidebar ? sidebar.getBoundingClientRect().right : linkRect.right;
    const tipRect = tip.getBoundingClientRect();

    let left = sidebarRight + 10;
    const maxLeft = window.innerWidth - tipRect.width - 12;
    let placedInside = false;
    if (left > maxLeft) {
      left = Math.max(12, linkRect.left);
      placedInside = true;
    }

    let top = linkRect.top + linkRect.height / 2;
    const halfH = tipRect.height / 2;
    top = Math.max(halfH + 8, Math.min(window.innerHeight - halfH - 8, top));

    tip.classList.toggle('no-caret', placedInside);
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
    tip.classList.add('is-visible');
  }

  function hide() {
    activeLink = null;
    if (!tooltip) return;
    tooltip.classList.remove('is-visible');
    tooltip.setAttribute('aria-hidden', 'true');
  }

  document.addEventListener('pointerover', (e) => {
    const link = e.target && e.target.closest && e.target.closest('.sidebar-nav a');
    if (!link) return;
    if (link === activeLink) return;
    showFor(link);
  });

  document.addEventListener('pointerout', (e) => {
    if (!activeLink) return;
    const related = e.relatedTarget;
    if (related && activeLink.contains(related)) return;
    if (e.target && e.target.closest && e.target.closest('.sidebar-nav a') === activeLink) {
      hide();
    }
  });

  document.addEventListener('focusin', (e) => {
    const link = e.target && e.target.closest && e.target.closest('.sidebar-nav a');
    if (!link) return;
    showFor(link);
  });

  document.addEventListener('focusout', () => hide());
  document.addEventListener('click', () => hide());
  window.addEventListener('scroll', hide, { capture: true, passive: true });
  window.addEventListener('resize', hide, { passive: true });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });

  function normalizeRoutePath(path) {
    let p = String(path || '/').split('#')[0].split('?')[0].trim();
    if (!p.startsWith('/')) p = '/' + p;
    p = p.replace(/\.md$/i, '');
    if (p.length > 1 && /\/README$/i.test(p)) {
      p = p.slice(0, -'README'.length);
    }
    return p;
  }

  function syncDocumentTitle(vm) {
    const routePath = normalizeRoutePath((vm && vm.route && vm.route.path) || '/');
    if (routePath === '/' || /^\/README$/i.test(routePath)) return;

    const links = document.querySelectorAll('.sidebar-nav a[href]');
    for (let i = 0; i < links.length; i++) {
      if (links[i].closest('.app-sub-sidebar')) continue;
      const rawHref = (links[i].getAttribute('href') || '').trim();
      if (!rawHref.startsWith('#')) continue;
      if (normalizeRoutePath(rawHref.slice(1)) === routePath) {
        return;
      }
    }

    const h1 = document.querySelector('.markdown-section h1');
    if (!h1) return;
    const heading = (h1.textContent || '').replace(/\s+/g, ' ').trim();
    if (!heading) return;

    const siteName =
      (window.$docsify && typeof window.$docsify.name === 'string' && window.$docsify.name.trim()) ||
      '';
    document.title = siteName ? heading + ' | ' + siteName : heading;
  }

  function sidebarRoutePlugin(hook, vm) {
    hook.init(function () {
      canonicalizeBareAdrHash();
    });

    hook.doneEach(function () {
      if (vm && vm.route && vm.route.path === '/adr') {
        const hash = window.location.hash || '';
        const match = hash.match(/^#\/adr(\?.*)?$/);
        if (match) {
          window.location.replace(
            window.location.pathname + window.location.search + '#/adr/' + (match[1] || '')
          );
          return;
        }
      }
      syncDocumentTitle(vm);
      window.requestAnimationFrame(() => syncDocumentTitle(vm));
    });

    hook.ready(function () {
      syncDocumentTitle(vm);
    });
  }

  window.$docsify = window.$docsify || {};
  window.$docsify.plugins = (window.$docsify.plugins || []).concat(sidebarRoutePlugin);
})();
