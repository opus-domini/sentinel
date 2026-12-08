/* Faber Docsify sidebar overflow popover tooltip, bare /adr canonicalization, route title sync, active-entry fixes & section scroll-spy */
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

  const BASE_TITLE = document.title;

  function syncDocumentTitle(vm) {
    const routePath = normalizeRoutePath((vm && vm.route && vm.route.path) || '/');
    if (routePath === '/') {
      document.title = BASE_TITLE;
      return;
    }

    let label = '';
    const links = document.querySelectorAll('.sidebar-nav a[href]');
    for (let i = 0; i < links.length; i++) {
      if (links[i].closest('.app-sub-sidebar')) continue;
      const rawHref = (links[i].getAttribute('href') || '').trim();
      if (rawHref.startsWith('#') && normalizeRoutePath(rawHref.slice(1)) === routePath) {
        label = (links[i].dataset.fullTitle || links[i].textContent || '').trim();
        break;
      }
    }
    if (!label) {
      const h1 = document.querySelector('.markdown-section h1');
      label = h1 ? (h1.textContent || '').replace(/\s+/g, ' ').trim() : '';
    }
    if (!label) return;

    const siteName =
      (window.$docsify && typeof window.$docsify.name === 'string' && window.$docsify.name.trim()) ||
      '';
    document.title = siteName ? label + ' | ' + siteName : label;
  }

  // Docsify marks the longest sidebar href that prefixes the route as active, and every route starts
  // with '#/', so a route without its own entry (the 404 page) highlights Overview.
  function clearRootFallbackActive(vm) {
    if (normalizeRoutePath((vm && vm.route && vm.route.path) || '/') === '/') return;
    const home = document.querySelector('.sidebar-nav a[href="#/"]');
    if (home && home.parentElement) home.parentElement.classList.remove('active');
  }

  function safeDecodeURIComponent(value) {
    try {
      return decodeURIComponent(value);
    } catch (_) {
      return value;
    }
  }

  // Docsify's scroll-spy ignores topMargin and only reacts when the anchor nearest the viewport
  // top is listed in the sidebar (subMaxLevel: 2), so anchor jumps, H3-heavy sections and short
  // trailing sections leave the wrong entry active. Re-sync after Docsify's own scroll handler.
  function syncSubSidebarActive() {
    const items = new Map();
    document.querySelectorAll('.sidebar-nav .app-sub-sidebar li').forEach((li) => {
      const link = li.querySelector('a[href*="?id="]');
      if (link) items.set(safeDecodeURIComponent(link.getAttribute('href').split('?id=')[1].split('&')[0]), li);
    });
    const headings = Array.from(document.querySelectorAll('.markdown-section h2[id]')).filter((h) =>
      items.has(h.id)
    );
    if (!headings.length) return;

    const offset = ((window.$docsify && window.$docsify.topMargin) || 0) + 8;
    let current = headings[0];
    for (const h of headings) {
      if (h.getBoundingClientRect().top > offset) break;
      current = h;
    }

    const doc = document.documentElement;
    if (window.scrollY > 0 && window.innerHeight + window.scrollY >= doc.scrollHeight - 2) {
      // Short trailing sections never reach the top: at the bottom, keep the section linked in the
      // hash (a sidebar click) when it is on screen, otherwise fall back to the last section.
      const hashId = safeDecodeURIComponent((window.location.hash.split('?id=')[1] || '').split('&')[0]);
      const linked = headings.find((h) => h.id === hashId && h.getBoundingClientRect().top >= 0);
      current = linked || headings[headings.length - 1];
    }

    items.forEach((li, id) => li.classList.toggle('active', id === current.id));
  }

  window.addEventListener('scroll', () => window.requestAnimationFrame(syncSubSidebarActive), {
    passive: true,
  });

  // Docsify scrolls only on hashchange, so a link to the section already in the URL (the active sidebar
  // sub-item, or a second in-page link to the same heading) does nothing. Scroll to it here; headings
  // carry scroll-margin-top, so it lands at the same offset as a normal jump.
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target && e.target.closest && e.target.closest('a[href*="?id="]');
    if (!link || link.getAttribute('href') !== window.location.hash) return;
    const id = safeDecodeURIComponent(link.getAttribute('href').split('?id=')[1].split('&')[0]);
    const target = document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    target.scrollIntoView({ behavior: 'auto', block: 'start' });
  });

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
      window.requestAnimationFrame(() => {
        syncDocumentTitle(vm);
        clearRootFallbackActive(vm);
      });
      window.requestAnimationFrame(syncSubSidebarActive);
    });

    hook.ready(function () {
      syncDocumentTitle(vm);
    });
  }

  window.$docsify = window.$docsify || {};
  window.$docsify.plugins = (window.$docsify.plugins || []).concat(sidebarRoutePlugin);
})();
