/* Faber Docsify sidebar overflow popover tooltip, directory indexes, route title sync, active-entry fixes, section scroll-spy, drawer, toggle labels & plain page entries */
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

  function safeDecodeURIComponent(value) {
    try {
      return decodeURIComponent(value);
    } catch (_) {
      return value;
    }
  }

  // Docsify marks the last section whose heading is in the upper half of the window. A short
  // section then loses its mark to the next one while it is still at the top, and a short last
  // section never gets it. The mark goes to the last section whose heading reached its landing
  // line: after every scroll, and after every mark Docsify sets.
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

    const offset = parseFloat(getComputedStyle(headings[0]).scrollMarginTop) + 8;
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

  // Docsify keeps the state of the sidebar in its class show. It names the control in English,
  // gives it no state before the first use and resets the state of the button around it on
  // every page. Both get the state of the sidebar, and the control the label of the site,
  // whenever one of them changes. A value is written only when it differs, so the writes
  // made here start no further round.
  function syncToggle() {
    const sidebar = document.querySelector('.sidebar');
    const control = document.querySelector('.sidebar-toggle-button');
    if (!sidebar || !control) return;
    const shown = sidebar.classList.contains('show');
    const labels = window.$docsify.sidebarI18n || {};
    const say = (element, name, value) => {
      if (value && element.getAttribute(name) !== value) element.setAttribute(name, value);
    };
    say(control, 'aria-label', shown ? labels.hide : labels.show);
    say(control, 'aria-expanded', String(shown));
    say(control.parentElement, 'aria-expanded', String(shown));
    say(control.parentElement, 'title', labels.shortcut);
  }

  // On a click on the entry of the open page Docsify folds its sections, by a class that
  // the theme gives no look, and says folded or unfolded on the entry. The sections stay
  // listed here, as in every release of the portal, so the entry makes no such claim.
  function plainPageEntries() {
    document.querySelectorAll('.sidebar-nav a[aria-expanded]').forEach((entry) => entry.removeAttribute('aria-expanded'));
  }

  // Below 768px the sidebar is a drawer over the page (see the drawer rules in theme.css).
  // Docsify makes the page behind it inert and keeps the drawer open after a tap on a page
  // that has sections. A tap on a link of the drawer, or beside the drawer, closes it. A tap
  // on the control is Docsify's alone: it never reaches the document.
  const drawerLayout = window.matchMedia('(max-width: 768px)');
  document.addEventListener('click', (e) => {
    if (!drawerLayout.matches || !document.querySelector('.sidebar.show')) return;
    if (!e.target.closest('.sidebar') || e.target.closest('a')) {
      document.querySelector('.sidebar-toggle-button')?.click();
    }
  });

  function sidebarRoutePlugin(hook, vm) {
    hook.doneEach(function () {
      markAdrIndex();
      syncPage(vm);
      window.requestAnimationFrame(() => {
        syncPage(vm);
        // Keep the page and its section links visible on direct visits and search jumps.
        const current = document.querySelector('.sidebar-nav a[aria-current="page"]');
        current?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
      window.requestAnimationFrame(syncSubSidebarActive);
    });

    hook.ready(function () {
      syncPage(vm);
      syncToggle();
      const toggle = new MutationObserver(syncToggle);
      toggle.observe(document.querySelector('.sidebar'), { attributeFilter: ['class'] });
      toggle.observe(document.querySelector('.sidebar-toggle'), { attributeFilter: ['aria-label', 'aria-expanded'], subtree: true });
      const nav = document.querySelector('.sidebar-nav');
      new MutationObserver(syncSubSidebarActive).observe(nav, { attributeFilter: ['class'], subtree: true });
      plainPageEntries();
      new MutationObserver(plainPageEntries).observe(nav, { attributeFilter: ['aria-expanded'], subtree: true });
    });
  }

  window.$docsify = window.$docsify || {};
  window.$docsify.plugins = (window.$docsify.plugins || []).concat(sidebarRoutePlugin);
})();
