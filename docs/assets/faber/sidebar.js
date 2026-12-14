/* Faber Docsify sidebar overflow popover tooltip, directory indexes, route title sync, active-entry fixes & section scroll-spy */
(function () {
  let tooltip = null;
  let activeLink = null;

  const NON_MD_ASSET_RE = /\.(?:png|jpe?g|gif|svg|webp|ico|pdf|css|js|mjs|json|html?|xml|zip|tar|gz|mp4|webm|woff2?|ttf)$/i;

  // Search and ADR navigation share one request per Markdown file.
  const requests = new Map();
  function fetchText(path) {
    if (!requests.has(path)) {
      requests.set(path, fetch(path, { cache: 'no-cache' })
        .then((res) => (res.ok ? res.text() : ''))
        .catch(() => {
          requests.delete(path);
          return '';
        }));
    }
    return requests.get(path);
  }

  function resolveSubtreeMarkdownFile(rawHref, baseDir) {
    let href = String(rawHref || '').trim();
    if (!href) return '';
    if (href.startsWith('<') && href.endsWith('>')) {
      href = href.slice(1, -1).trim();
    } else {
      const spaceIdx = href.search(/\s/);
      if (spaceIdx > 0) href = href.slice(0, spaceIdx);
    }
    if (!href || href.startsWith('#') || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(href) || href.includes('\\')) {
      return '';
    }
    href = href.split('#')[0].split('?')[0].trim();
    if (!href) return '';

    const combined = href.startsWith('/') ? href.replace(/^\/+/, '') : baseDir + '/' + href;
    const rawWithIndex = combined.endsWith('/') ? combined + 'README.md' : combined;
    const parts = rawWithIndex.split('/');
    const stack = [];
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i];
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (!stack.length) return '';
        stack.pop();
      } else {
        stack.push(seg);
      }
    }
    if (!stack.length) return '';

    let resolved = stack.join('/');
    if (NON_MD_ASSET_RE.test(resolved)) return '';
    if (!resolved.endsWith('.md')) resolved += '.md';
    if (!resolved.startsWith(baseDir + '/')) return '';
    return resolved;
  }

  window.faberDocs = { fetchText, resolveSubtreeMarkdownFile, normalizeRoutePath };

  // A trailing <!-- adr --> marks a directory independently of its name and locale.
  function markAdrIndex() {
    for (const link of document.querySelectorAll('.sidebar-nav a[href^="#/"][href$="/"]')) {
      if (link.hash === '#/' || link.closest('.app-sub-sidebar')) continue;
      const marked = Array.from(link.parentNode.childNodes).some(
        (node) => node.nodeType === Node.COMMENT_NODE && node.data.trim() === 'adr'
      );
      if (marked) {
        link.dataset.adrIndex = '';
        return;
      }
    }
  }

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

  function syncPage(vm) {
    const routePath = normalizeRoutePath((vm && vm.route && vm.route.path) || '/');
    let label = '';
    for (const link of document.querySelectorAll('.sidebar-nav a[href^="#/"]')) {
      if (link.closest('.app-sub-sidebar')) continue;
      if (!label && normalizeRoutePath(link.hash.slice(1)) === routePath) {
        link.setAttribute('aria-current', 'page');
        label = (link.dataset.fullTitle || link.textContent || '').trim();
      } else {
        link.removeAttribute('aria-current');
      }
    }
    if (routePath === '/') {
      document.title = BASE_TITLE;
      return;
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

  // Docsify flips body.close without telling assistive technology. The class hides the sidebar
  // above 768px and opens the drawer below it (see the mobile drawer rules in theme.css).
  const drawerLayout = window.matchMedia('(max-width: 768px)');
  function syncToggleState() {
    const toggle = document.querySelector('.sidebar-toggle');
    if (!toggle) return;
    const flipped = document.body.classList.contains('close');
    toggle.setAttribute('aria-expanded', String(drawerLayout.matches ? flipped : !flipped));
  }

  function sidebarRoutePlugin(hook, vm) {
    hook.doneEach(function () {
      markAdrIndex();
      syncPage(vm);
      window.requestAnimationFrame(() => {
        syncPage(vm);
        clearRootFallbackActive(vm);
        // Keep the page and its section links visible on direct visits and search jumps.
        const current = document.querySelector('.sidebar-nav a[aria-current="page"]');
        current?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
      window.requestAnimationFrame(syncSubSidebarActive);
    });

    hook.ready(function () {
      syncPage(vm);
      syncToggleState();
      new MutationObserver(syncToggleState).observe(document.body, { attributes: true, attributeFilter: ['class'] });
      drawerLayout.addEventListener('change', syncToggleState);
      document.querySelector('.skip-content')?.addEventListener('click', () => {
        const content = document.getElementById('main');
        if (!content) return;
        const heading = content.querySelector('h1 a.anchor');
        if (!heading) content.tabIndex = -1;
        const target = heading || content;
        target.focus({ preventScroll: true });
        content.scrollIntoView({ block: 'start', behavior: 'instant' });
      });
    });
  }

  window.$docsify = window.$docsify || {};
  window.$docsify.plugins = (window.$docsify.plugins || []).concat(sidebarRoutePlugin);
})();
