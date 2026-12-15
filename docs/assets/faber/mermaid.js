/* Faber Docsify Mermaid renderer, inline pan and zoom, fullscreen lightbox & anchor re-scroll */
(function () {
  // Wait (at most 3s) for Inter so Mermaid measures labels with the final font. The page requests
  // Inter as one variable face, so this load covers every weight a diagram draws with.
  const fontsReady = document.fonts
    ? Promise.race([
        document.fonts.load('14px "Inter"'),
        new Promise((resolve) => setTimeout(resolve, 3000))
      ]).catch(() => undefined)
    : Promise.resolve();
  // Every color Mermaid draws with comes from a variable of the theme, and none is written
  // here. The border of a node is the accent, each other role has a variable of its own, and
  // a variable that starts with --_ is a wash the theme mixes from its hue.
  const PALETTE = {
    primaryColor: '--diagram-node-fill',
    primaryTextColor: '--diagram-text',
    primaryBorderColor: '--accent',
    secondaryColor: '--_diagram-secondary-fill',
    secondaryTextColor: '--diagram-text',
    secondaryBorderColor: '--diagram-secondary',
    tertiaryColor: '--diagram-group-fill',
    tertiaryTextColor: '--diagram-loop-text',
    tertiaryBorderColor: '--diagram-lifeline',
    lineColor: '--diagram-edge',
    textColor: '--_diagram-soft-text',
    mainBkg: '--diagram-node-fill',
    nodeBorder: '--accent',
    clusterBkg: '--diagram-group-fill',
    clusterBorder: '--diagram-group-border',
    titleColor: '--diagram-text',
    edgeLabelBackground: '--diagram-edge-label-fill',
    actorBkg: '--_diagram-actor-fill',
    actorBorder: '--_diagram-actor-border',
    actorTextColor: '--diagram-text',
    actorLineColor: '--diagram-lifeline',
    signalColor: '--diagram-edge',
    signalTextColor: '--diagram-text',
    noteBkgColor: '--_diagram-note-fill',
    noteTextColor: '--diagram-text',
    noteBorderColor: '--diagram-note',
    labelBoxBkgColor: '--_diagram-actor-fill',
    labelBoxBorderColor: '--diagram-loop',
    labelTextColor: '--diagram-text',
    loopTextColor: '--diagram-loop-text',
    activationBkgColor: '--_diagram-activation-fill',
    activationBorderColor: '--diagram-activation'
  };
  const warned = new Set();

  // What the theme itself declares in its :root rule, which a team's sheet does not change.
  function themeDeclarations() {
    for (const sheet of document.styleSheets) {
      if (!sheet.href || !/\/assets\/faber\/theme\.css([?#]|$)/.test(sheet.href)) continue;
      try {
        for (const rule of sheet.cssRules) if (rule.selectorText === ':root') return rule.style;
      } catch (error) {
        return null;
      }
    }
    return null;
  }

  // Mermaid reads hex digits, rgb() and hsl(), and no variable. Mixed in sRGB with nothing, any
  // color the browser computes comes back as color(srgb r g b / a), whose channels give hex
  // digits. Reading the text, not a painted pixel, keeps the colors in a browser that hides
  // what a canvas holds from scripts.
  function channels(color) {
    const srgb = color.match(/^color\(srgb (\S+) (\S+) (\S+)(?: \/ (\S+))?\)$/);
    const legacy = color.match(/^rgba?\((\S+), (\S+), (\S+)(?:, (\S+))?\)$/);
    const match = srgb || legacy;
    if (!match) return color;
    const scale = srgb ? 255 : 1;
    const [r, g, b] = match
      .slice(1, 4)
      .map((value) => Math.min(255, Math.max(0, Math.round(Number(value) * scale))));
    const alpha = match[4] === undefined ? 1 : Number(match[4]);
    if (alpha < 1) return `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 1000) / 1000})`;
    return '#' + [r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('');
  }

  // The colors of the palette as the page computes them now. A hue that is no color takes the
  // value of the theme and says so once. A wash is mixed from the theme's own declaration over
  // the hues just read, so a wrong hue does not take its wash with it.
  function readPalette() {
    const root = getComputedStyle(document.documentElement);
    const theme = themeDeclarations();
    const probe = document.body.appendChild(document.createElement('span'));
    probe.hidden = true;
    const names = [...new Set(Object.values(PALETTE))];
    for (const name of names.filter((name) => !name.startsWith('--_'))) {
      let value = root.getPropertyValue(name).trim();
      if (!value || !CSS.supports('color', value)) {
        if (!warned.has(name)) {
          warned.add(name);
          console.warn(`${name} is not a color, so diagrams use the value of the theme`);
        }
        value = theme ? theme.getPropertyValue(name).trim() : '';
      }
      probe.style.setProperty(name, value);
    }
    const colors = {};
    for (const name of names) {
      const declared = name.startsWith('--_') && theme ? theme.getPropertyValue(name).trim() : '';
      probe.style.color = `color-mix(in srgb, ${declared || `var(${name})`} 100%, transparent)`;
      colors[name] = channels(getComputedStyle(probe).color);
    }
    probe.remove();
    return Object.fromEntries(Object.entries(PALETTE).map(([key, name]) => [key, colors[name]]));
  }

  function settings(palette) {
    return {
      startOnLoad: false,
      theme: 'base',
      look: 'classic',
      securityLevel: 'strict',
      suppressErrorRendering: true,
      // Sequence diagrams size their text from this value, not from the theme's fontSize.
      fontSize: 14,
      // No layout is named, so Mermaid chooses: ELK for a flowchart or a state diagram, and
      // dagre for the one whose frontmatter asks for it. ELK has its own spacing and its own
      // routes, so nodeSpacing, rankSpacing and curve reach a dagre diagram alone. A node is
      // as wide as its text under both: minNodeWidth 0 turns off the common width Mermaid
      // would give every short label.
      flowchart: {
        useMaxWidth: false,
        subGraphTitleMargin: {
          top: 8,
          bottom: 14
        },
        wrappingWidth: 320,
        htmlLabels: true,
        curve: 'basis',
        padding: 10,
        nodeSpacing: 24,
        rankSpacing: 36,
        minNodeWidth: 0
      },
      state: {
        minNodeWidth: 0
      },
      sequence: {
        useMaxWidth: false,
        mirrorActors: false,
        actorMargin: 24,
        width: 76,
        height: 42
      },
      themeVariables: {
        darkMode: true,
        background: 'transparent',
        fontFamily: '"Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        fontSize: '14px',
        ...palette
      }
    };
  }

  // The palette Mermaid holds now, as JSON, so a pass draws again with a new one only when a
  // color changed.
  let drawnWith = '';
  function paletteOf(mermaid) {
    const palette = readPalette();
    const key = JSON.stringify(palette);
    if (key !== drawnWith) {
      mermaid.initialize(settings(palette));
      drawnWith = key;
    }
    return mermaid;
  }

  // Configure Mermaid as soon as it loads, before the fonts: its own start on window load would
  // otherwise draw the waiting blocks with its default theme.
  window.mermaidReady = import(
    'https://cdn.jsdelivr.net/npm/mermaid@12.4.1/dist/mermaid.esm.min.mjs'
  ).then(({ default: mermaid }) => {
    paletteOf(mermaid);
    return fontsReady.then(() => mermaid);
  });
  // The module can fail before Docsify renders the first page, so its failure is handled at
  // once and is no uncaught error. A page with a diagram reports it below and shows the source.
  window.mermaidReady.catch(() => undefined);

  function renderMermaid(hook) {
    // Mermaid empties a block before drawing in it, so keep each source for a failed drawing.
    const sources = new WeakMap();
    let renderGeneration = 0;
    const anchorSettleMs = 560;
    let anchorTimer = null;
    let anchorDeadline = 0;

    const customI18n = (window.$docsify && window.$docsify.mermaidZoomI18n) || {};
    const I18N = {
      zoomOut: customI18n.zoomOut || 'Zoom out',
      zoomIn: customI18n.zoomIn || 'Zoom in',
      resetZoom: customI18n.resetZoom || 'Reset zoom',
      expand: customI18n.expand || 'Open fullscreen zoom view',
      close: customI18n.close || 'Close',
      hint:
        customI18n.hint ||
        'Scroll to zoom · Drag or arrow keys to pan · Double-click to toggle · Esc to close'
    };

    // A wheel notch (deltaY 100) zooms about 15%. A trackpad sends many small deltas, and a pinch
    // arrives as ctrl+wheel with smaller ones still, so the step follows the delta and never
    // exceeds one notch per event.
    function wheelZoomFactor(e) {
      const unit = e.deltaMode === 1 ? 0.05 : e.deltaMode ? 1 : 0.002;
      const step = -e.deltaY * unit * (e.ctrlKey ? 10 : 1);
      return Math.pow(2, Math.max(-0.2, Math.min(0.2, step)));
    }

    const EXPAND_ICON =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>';
    const CLOSE_ICON =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M18 6L6 18M6 6l12 12"/></svg>';

    function getSvgBaseSize(svg) {
      const vb = svg.viewBox && svg.viewBox.baseVal;
      if (vb && vb.width > 0 && vb.height > 0) {
        return { width: vb.width, height: vb.height };
      }
      const rect = svg.getBoundingClientRect();
      return {
        width: Math.max(rect.width || 600, 100),
        height: Math.max(rect.height || 400, 100)
      };
    }

    let lightbox = null;
    function ensureLightbox() {
      if (lightbox) return lightbox;
      const root = document.createElement('div');
      root.className = 'mermaid-lightbox';
      root.hidden = true;
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-label', I18N.expand);

      const bar = document.createElement('div');
      bar.className = 'mermaid-lightbox-bar';
      const hint = document.createElement('span');
      hint.textContent = I18N.hint;
      const controls = document.createElement('div');
      controls.className = 'mermaid-lightbox-controls';

      const btnOut = document.createElement('button');
      btnOut.type = 'button';
      btnOut.className = 'mermaid-btn';
      btnOut.textContent = '-';
      btnOut.title = I18N.zoomOut;
      btnOut.setAttribute('aria-label', I18N.zoomOut);

      const btnReset = document.createElement('button');
      btnReset.type = 'button';
      btnReset.className = 'mermaid-btn';
      btnReset.textContent = '100%';
      btnReset.title = I18N.resetZoom;
      btnReset.setAttribute('aria-label', I18N.resetZoom);

      const btnIn = document.createElement('button');
      btnIn.type = 'button';
      btnIn.className = 'mermaid-btn';
      btnIn.textContent = '+';
      btnIn.title = I18N.zoomIn;
      btnIn.setAttribute('aria-label', I18N.zoomIn);

      const btnClose = document.createElement('button');
      btnClose.type = 'button';
      btnClose.className = 'mermaid-btn';
      btnClose.innerHTML = CLOSE_ICON;
      btnClose.title = I18N.close;
      btnClose.setAttribute('aria-label', I18N.close);

      controls.append(btnOut, btnReset, btnIn, btnClose);
      bar.append(hint, controls);

      const stage = document.createElement('div');
      stage.className = 'mermaid-lightbox-stage';
      const canvas = document.createElement('div');
      canvas.className = 'mermaid-lightbox-canvas';
      stage.appendChild(canvas);

      root.append(bar, stage);
      document.body.appendChild(root);

      const state = {
        open: false,
        baseW: 600,
        baseH: 400,
        fitScale: 1,
        scale: 1,
        tx: 0,
        ty: 0,
        dragging: false,
        downOnBackdrop: false,
        moved: false,
        startX: 0,
        startY: 0,
        origTx: 0,
        origTy: 0,
        prevOverflow: ''
      };
      let opener = null;

      function applyTransform() {
        canvas.style.transform =
          'translate(' + state.tx + 'px, ' + state.ty + 'px) scale(' + state.scale + ')';
        btnReset.textContent = Math.round(state.scale * 100) + '%';
      }

      function fitToStage() {
        const rect = stage.getBoundingClientRect();
        const pad = 48;
        const availW = Math.max(rect.width - pad, 120);
        const availH = Math.max(rect.height - pad, 120);
        const fit = Math.min(availW / state.baseW, availH / state.baseH, 1.8);
        state.fitScale = Math.max(0.35, fit);
        state.scale = state.fitScale;
        state.tx = (rect.width - state.baseW * state.scale) / 2;
        state.ty = (rect.height - state.baseH * state.scale) / 2;
        applyTransform();
      }

      function zoomAt(factor, clientX, clientY) {
        const rect = stage.getBoundingClientRect();
        const mx = clientX - rect.left;
        const my = clientY - rect.top;
        const nextScale = Math.min(6, Math.max(0.25, state.scale * factor));
        const ratio = nextScale / state.scale;
        state.tx = mx - (mx - state.tx) * ratio;
        state.ty = my - (my - state.ty) * ratio;
        state.scale = nextScale;
        applyTransform();
      }

      function zoomCenter(factor) {
        const rect = stage.getBoundingClientRect();
        zoomAt(factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
      }

      function close() {
        if (!state.open) return;
        state.open = false;
        root.hidden = true;
        canvas.innerHTML = '';
        document.body.style.overflow = state.prevOverflow;
        if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
        opener = null;
      }

      function open(svg) {
        const size = getSvgBaseSize(svg);
        state.baseW = size.width;
        state.baseH = size.height;
        const clone = svg.cloneNode(true);
        clone.removeAttribute('style');
        clone.setAttribute('width', String(size.width));
        clone.setAttribute('height', String(size.height));
        clone.style.width = size.width + 'px';
        clone.style.height = size.height + 'px';
        canvas.innerHTML = '';
        canvas.appendChild(clone);

        state.prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        root.hidden = false;
        state.open = true;
        fitToStage();
        opener = document.activeElement;
        btnClose.focus();
      }

      btnIn.addEventListener('click', () => zoomCenter(1.25));
      btnOut.addEventListener('click', () => zoomCenter(0.8));
      btnReset.addEventListener('click', fitToStage);
      btnClose.addEventListener('click', close);

      stage.addEventListener(
        'wheel',
        (e) => {
          if (!state.open) return;
          e.preventDefault();
          if (e.deltaY) zoomAt(wheelZoomFactor(e), e.clientX, e.clientY);
        },
        { passive: false }
      );

      stage.addEventListener('dblclick', (e) => {
        if (!state.open) return;
        if (Math.abs(state.scale - state.fitScale) < 0.08) {
          zoomAt(2 / state.scale, e.clientX, e.clientY);
        } else {
          fitToStage();
        }
      });

      stage.addEventListener('pointerdown', (e) => {
        if (!state.open || e.button !== 0) return;
        state.dragging = true;
        state.downOnBackdrop = e.target === stage;
        state.moved = false;
        state.startX = e.clientX;
        state.startY = e.clientY;
        state.origTx = state.tx;
        state.origTy = state.ty;
        stage.classList.add('is-dragging');
        if (typeof stage.setPointerCapture === 'function') {
          try {
            stage.setPointerCapture(e.pointerId);
          } catch (_) {}
        }
      });

      stage.addEventListener('pointermove', (e) => {
        if (!state.dragging) return;
        const dx = e.clientX - state.startX;
        const dy = e.clientY - state.startY;
        if (!state.moved && Math.hypot(dx, dy) >= 4) {
          state.moved = true;
        }
        state.tx = state.origTx + dx;
        state.ty = state.origTy + dy;
        applyTransform();
      });

      function endDrag(e) {
        if (!state.dragging) return;
        state.dragging = false;
        stage.classList.remove('is-dragging');
        if (e && typeof stage.releasePointerCapture === 'function') {
          try {
            stage.releasePointerCapture(e.pointerId);
          } catch (_) {}
        }
      }

      stage.addEventListener('pointerup', endDrag);
      stage.addEventListener('pointercancel', endDrag);

      stage.addEventListener('click', () => {
        const shouldClose = state.open && state.downOnBackdrop && !state.moved;
        state.downOnBackdrop = false;
        if (shouldClose) {
          close();
        }
      });

      // Two-finger pinch zooms the canvas; touch-action: none on the stage disables native zoom.
      const touches = new Map();
      let pinchDist = 0;
      let pinchScale = 1;
      const spread = () => {
        const [a, b] = Array.from(touches.values());
        return { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      };
      stage.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch') return;
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size === 2) {
          // Stop the pan but keep the stage's capture on this finger, so its pointerup
          // reaches the stage (even when lifted over the toolbar) and leaves the Map.
          state.downOnBackdrop = false;
          state.moved = true;
          endDrag();
          pinchDist = spread().d;
          pinchScale = state.scale;
        }
      });
      stage.addEventListener('pointermove', (e) => {
        if (!touches.has(e.pointerId)) return;
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size === 2 && pinchDist > 0) {
          const s = spread();
          zoomAt((pinchScale * s.d) / pinchDist / state.scale, s.cx, s.cy);
        }
      });
      ['pointerup', 'pointercancel'].forEach((type) =>
        stage.addEventListener(type, (e) => {
          touches.delete(e.pointerId);
          if (touches.size < 2) pinchDist = 0;
        })
      );

      const focusOrder = [btnOut, btnReset, btnIn, btnClose];
      const panKeys = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

      window.addEventListener('keydown', (e) => {
        if (!state.open) return;
        if (e.key === 'Tab') {
          // Keep focus inside the modal, including after a click on the stage moved it to body.
          e.preventDefault();
          const i = focusOrder.indexOf(document.activeElement);
          const step = e.shiftKey ? focusOrder.length - 1 : 1;
          const next = i === -1 ? (e.shiftKey ? focusOrder.length - 1 : 0) : (i + step) % focusOrder.length;
          focusOrder[next].focus();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          close();
        } else if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          zoomCenter(1.25);
        } else if (e.key === '-') {
          e.preventDefault();
          zoomCenter(0.8);
        } else if (e.key === '0') {
          e.preventDefault();
          fitToStage();
        } else if (e.key in panKeys) {
          // Like scrolling: the right arrow reveals what lies to the right.
          e.preventDefault();
          const step = e.shiftKey ? 240 : 60;
          state.tx -= panKeys[e.key][0] * step;
          state.ty -= panKeys[e.key][1] * step;
          applyTransform();
        }
      });

      lightbox = { open, close };
      return lightbox;
    }

    // Mermaid paints g.clusters before g.edgePaths, so edges entering a subgraph
    // strike through its title. Re-insert titles above edge paths (still below edge
    // labels and nodes) so the .cluster-label span background in theme.css masks them.
    function raiseClusterLabels(diagram) {
      diagram.querySelectorAll('g.root').forEach((root) => {
        const edgeLabels = root.querySelector(':scope > g.edgeLabels');
        if (!edgeLabels) return;
        root
          .querySelectorAll(':scope > g.clusters > g.cluster > g.cluster-label')
          .forEach((label) => root.insertBefore(label, edgeLabels));
      });
    }

    function attachZoomControls(diagram) {
      if (!diagram.isConnected || diagram.closest('.mermaid-frame')) return;
      const svg = diagram.querySelector('svg');
      if (!svg) return;

      const base = getSvgBaseSize(svg);
      let scale = 1;
      let panX = 0;
      let panY = 0;
      let drag = null;

      const frame = document.createElement('div');
      frame.className = 'mermaid-frame';

      const header = document.createElement('div');
      header.className = 'mermaid-header';
      const title = svg.querySelector(':scope > title');
      if (title) {
        const heading = document.createElement('span');
        heading.textContent = title.textContent;
        heading.setAttribute('aria-hidden', 'true');
        header.appendChild(heading);
      }

      const toolbar = document.createElement('div');
      toolbar.className = 'mermaid-toolbar';

      const btnOut = document.createElement('button');
      btnOut.type = 'button';
      btnOut.className = 'mermaid-btn';
      btnOut.textContent = '-';
      btnOut.title = I18N.zoomOut;
      btnOut.setAttribute('aria-label', I18N.zoomOut);

      const btnReset = document.createElement('button');
      btnReset.type = 'button';
      btnReset.className = 'mermaid-btn';
      btnReset.textContent = '100%';
      btnReset.title = I18N.resetZoom;
      btnReset.setAttribute('aria-label', I18N.resetZoom);

      const btnIn = document.createElement('button');
      btnIn.type = 'button';
      btnIn.className = 'mermaid-btn';
      btnIn.textContent = '+';
      btnIn.title = I18N.zoomIn;
      btnIn.setAttribute('aria-label', I18N.zoomIn);

      const btnExpand = document.createElement('button');
      btnExpand.type = 'button';
      btnExpand.className = 'mermaid-btn';
      btnExpand.innerHTML = EXPAND_ICON;
      btnExpand.title = I18N.expand;
      btnExpand.setAttribute('aria-label', I18N.expand);

      function setInlineScale(next) {
        // Keep the same point under the center when moving from a fitted drawing to zoom.
        const centerX = scale > 1
          ? (diagram.scrollLeft + diagram.clientWidth / 2) / diagram.scrollWidth
          : 0.5 - panX;
        const centerY = scale > 1
          ? (diagram.scrollTop + diagram.clientHeight / 2) / diagram.scrollHeight
          : 0.5 - panY;
        // Zoom inside the fitted frame without stretching the article or its paired diagram.
        if (scale <= 1 && next > 1) diagram.style.maxHeight = diagram.clientHeight + 'px';
        // A gesture that crosses 100% stops there, so the fitted drawing is easy to get back to.
        scale = Math.min(4, Math.max(0.5, (scale - 1) * (next - 1) < 0 ? 1 : next));
        panX = panY = 0;
        svg.style.translate = '';
        if (scale <= 1) diagram.style.maxHeight = '';
        diagram.classList.toggle('is-zoomed', scale > 1);
        svg.style.maxWidth = 'none';
        svg.style.width = 'min(' + scale * 100 + '%, ' + Math.ceil(base.width * scale) + 'px)';
        svg.style.height = 'auto';
        diagram.scrollLeft = centerX * diagram.scrollWidth - diagram.clientWidth / 2;
        diagram.scrollTop = centerY * diagram.scrollHeight - diagram.clientHeight / 2;
        btnReset.textContent = Math.round(scale * 100) + '%';
      }

      btnOut.addEventListener('click', (e) => {
        e.stopPropagation();
        setInlineScale(scale - 0.25);
      });
      btnIn.addEventListener('click', (e) => {
        e.stopPropagation();
        setInlineScale(scale + 0.25);
      });
      btnReset.addEventListener('click', (e) => {
        e.stopPropagation();
        setInlineScale(1);
      });
      btnExpand.addEventListener('click', (e) => {
        e.stopPropagation();
        ensureLightbox().open(svg);
      });

      diagram.addEventListener(
        'wheel',
        (e) => {
          if (!(e.ctrlKey || e.metaKey)) return;
          e.preventDefault();
          if (e.deltaY) setInlineScale(scale * wheelZoomFactor(e));
        },
        { passive: false }
      );

      diagram.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        e.preventDefault();
        diagram.setPointerCapture(e.pointerId);
        diagram.classList.add('is-dragging');
        const { width, height } = svg.getBoundingClientRect();
        drag = {
          id: e.pointerId,
          x: e.clientX - panX * width + diagram.scrollLeft,
          y: e.clientY - panY * height + diagram.scrollTop,
          width,
          height
        };
      });

      diagram.addEventListener('pointermove', (e) => {
        if (!drag || drag.id !== e.pointerId) return;
        if (scale > 1) {
          diagram.scrollLeft = drag.x - e.clientX;
          diagram.scrollTop = drag.y - e.clientY;
          return;
        }
        // A fitted drawing has no scroll range. Relative offsets survive a sidebar resize.
        panX = Math.max(-0.5, Math.min(0.5, (e.clientX - drag.x) / drag.width));
        panY = Math.max(-0.5, Math.min(0.5, (e.clientY - drag.y) / drag.height));
        svg.style.translate = panX * 100 + '% ' + panY * 100 + '%';
      });

      diagram.addEventListener('lostpointercapture', (e) => {
        if (!drag || drag.id !== e.pointerId) return;
        drag = null;
        diagram.classList.remove('is-dragging');
      });

      toolbar.append(btnOut, btnReset, btnIn, btnExpand);
      header.appendChild(toolbar);
      diagram.parentNode.insertBefore(frame, diagram);
      frame.append(header, diagram);
      setInlineScale(1);
    }

    function clearAnchorTimer() {
      if (anchorTimer !== null) {
        window.clearTimeout(anchorTimer);
        anchorTimer = null;
      }
    }

    // After the reader's own input the page is theirs to place: nothing realigns it until the
    // next navigation. Registered before Docsify's router, so a click or Enter that navigates
    // is cleared before the new page renders.
    let readerMoved = false;
    ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((evt) => {
      window.addEventListener(
        evt,
        () => {
          readerMoved = true;
          clearAnchorTimer();
        },
        { passive: true }
      );
    });
    window.addEventListener('hashchange', () => {
      readerMoved = false;
    });

    function getHashAnchorTarget() {
      const hash = window.location.hash || '';
      const queryIndex = hash.indexOf('?');
      if (queryIndex === -1) return null;
      const params = new URLSearchParams(hash.slice(queryIndex + 1));
      const targetId = params.get('id');
      if (!targetId) return null;
      return (
        document.getElementById(targetId) ||
        (window.CSS && typeof window.CSS.escape === 'function'
          ? document.querySelector('[data-id="' + window.CSS.escape(targetId) + '"]')
          : null)
      );
    }

    function scrollToHashAnchor() {
      const target = getHashAnchorTarget();
      if (!target) return;
      target.scrollIntoView({ behavior: 'auto', block: 'start' });
    }

    function scheduleAnchorRealign(generation) {
      clearAnchorTimer();
      if (readerMoved) return;
      // Docsify's 500 ms scroll can outlive a quick jump to another page.
      // Reapply auto2top only within that window. User input cancels the timer.
      const remaining = anchorDeadline - performance.now();
      if (!getHashAnchorTarget()) {
        if (remaining > 0 && window.$docsify.auto2top === true) {
          anchorTimer = window.setTimeout(() => {
            anchorTimer = null;
            if (generation === renderGeneration && !getHashAnchorTarget()) window.scrollTo(0, 0);
          }, remaining);
        }
        return;
      }
      anchorDeadline = performance.now() + anchorSettleMs;
      window.requestAnimationFrame(() => {
        if (generation !== renderGeneration || readerMoved) return;
        scrollToHashAnchor();
      });
      anchorTimer = window.setTimeout(() => {
        anchorTimer = null;
        if (generation !== renderGeneration) return;
        const target = getHashAnchorTarget();
        if (!target) return;
        // A heading lands as far below the top as its scroll margin says.
        const landing = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
        if (Math.abs(target.getBoundingClientRect().top - landing) > 8) {
          target.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
      }, anchorSettleMs);
    }

    hook.doneEach(function () {
      const generation = ++renderGeneration;
      if (lightbox) lightbox.close();
      // Content inserted after Docsify's anchor jump (code-block headers, then any diagrams)
      // pushes the ?id= target down, so re-align it on every render and again after Mermaid.
      scheduleAnchorRealign(generation);
      // Swap the code blocks at once, hidden by .is-pending, so the source never shows while
      // Mermaid loads.
      document.querySelectorAll('pre[data-lang="mermaid"]').forEach((block) => {
        const source = block.querySelector('code');
        if (!source) return;
        const diagram = document.createElement('pre');
        diagram.className = 'mermaid is-pending';
        diagram.textContent = source.textContent;
        sources.set(diagram, source.textContent);
        block.replaceWith(diagram);
      });
      // Includes blocks an earlier pass over the same page swapped and then abandoned.
      const diagrams = Array.from(document.querySelectorAll('pre.mermaid.is-pending'));
      if (!diagrams.length) return;

      function showSource(diagram) {
        diagram.classList.remove('is-pending');
        if (diagram.querySelector('svg')) return;
        diagram.textContent = sources.get(diagram);
        diagram.classList.add('is-failed');
      }

      window.mermaidReady
        .then(async (mermaid) => {
          // The palette is read again on every page: a sheet of the team that applies late, or
          // a variable changed since the last page, reaches the next drawing.
          paletteOf(mermaid);
          // One diagram per run: a diagram Mermaid rejects keeps its source as text, and the
          // others still get their drawing and controls.
          const drawn = [];
          for (const diagram of diagrams) {
            if (generation !== renderGeneration) return;
            try {
              await mermaid.run({ nodes: [diagram] });
              diagram.classList.remove('is-pending');
              drawn.push(diagram);
            } catch (error) {
              if (generation !== renderGeneration) return;
              showSource(diagram);
              console.error('failed to render a Mermaid diagram', error);
            }
          }
          if (generation !== renderGeneration) return;
          // Frame them together, so the page settles in one step.
          for (const diagram of drawn) {
            raiseClusterLabels(diagram);
            attachZoomControls(diagram);
          }
          scheduleAnchorRealign(generation);
        })
        .catch((error) => {
          diagrams.forEach(showSource);
          console.error('failed to load Mermaid', error);
        });
    });
  }

  window.$docsify = window.$docsify || {};
  window.$docsify.plugins = (window.$docsify.plugins || []).concat(renderMermaid);
})();
