/* Faber Docsify Mermaid v11 renderer, inline zoom, fullscreen lightbox & anchor re-scroll */
(function () {
  window.mermaidReady = import(
    'https://cdn.jsdelivr.net/npm/mermaid@11.12.0/dist/mermaid.esm.min.mjs'
  ).then(({ default: mermaid }) => {
    mermaid.initialize({
      startOnLoad: false,
      theme: 'base',
      look: 'classic',
      securityLevel: 'strict',
      flowchart: {
        useMaxWidth: false,
        subGraphTitleMargin: {
          top: 8,
          bottom: 14
        },
        wrappingWidth: 320,
        htmlLabels: true,
        curve: 'basis',
        padding: 14,
        nodeSpacing: 42,
        rankSpacing: 52
      },
      themeVariables: {
        darkMode: true,
        background: 'transparent',
        fontFamily: '"Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        fontSize: '14px',
        primaryColor: '#1e293b',
        primaryTextColor: '#f8fafc',
        primaryBorderColor: '#38bdf8',
        secondaryColor: '#1e1b4b',
        secondaryTextColor: '#f8fafc',
        secondaryBorderColor: '#818cf8',
        tertiaryColor: '#0f172a',
        tertiaryTextColor: '#cbd5e1',
        tertiaryBorderColor: '#475569',
        lineColor: '#94a3b8',
        textColor: '#e2e8f0',
        mainBkg: '#1e293b',
        nodeBorder: '#38bdf8',
        clusterBkg: '#0f172a',
        clusterBorder: '#334155',
        titleColor: '#f8fafc',
        edgeLabelBackground: '#0f172a'
      }
    });
    return mermaid;
  });

  function renderMermaid(hook) {
    let renderGeneration = 0;
    let anchorTimer = null;

    const customI18n = (window.$docsify && window.$docsify.mermaidZoomI18n) || {};
    const I18N = {
      zoomOut: customI18n.zoomOut || 'Zoom out',
      zoomIn: customI18n.zoomIn || 'Zoom in',
      resetZoom: customI18n.resetZoom || 'Reset zoom',
      expand: customI18n.expand || 'Open fullscreen zoom view',
      close: customI18n.close || 'Close',
      hint: customI18n.hint || 'Scroll to zoom · Drag to pan · Double-click to toggle · Esc to close'
    };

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
        startX: 0,
        startY: 0,
        origTx: 0,
        origTy: 0,
        prevOverflow: ''
      };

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
          zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY);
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
        state.startX = e.clientX;
        state.startY = e.clientY;
        state.origTx = state.tx;
        state.origTy = state.ty;
        stage.classList.add('is-dragging');
        if (typeof stage.setPointerCapture === 'function') {
          stage.setPointerCapture(e.pointerId);
        }
      });

      stage.addEventListener('pointermove', (e) => {
        if (!state.dragging) return;
        state.tx = state.origTx + (e.clientX - state.startX);
        state.ty = state.origTy + (e.clientY - state.startY);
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

      stage.addEventListener('click', (e) => {
        if (
          e.target === stage &&
          Math.abs(e.clientX - state.startX) < 4 &&
          Math.abs(e.clientY - state.startY) < 4
        ) {
          close();
        }
      });

      window.addEventListener('keydown', (e) => {
        if (!state.open) return;
        if (e.key === 'Escape') {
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
        }
      });

      lightbox = { open, close };
      return lightbox;
    }

    function attachZoomControls(diagram) {
      if (!diagram.isConnected || diagram.closest('.mermaid-frame')) return;
      const svg = diagram.querySelector('svg');
      if (!svg) return;

      const base = getSvgBaseSize(svg);
      let scale = 1;

      const frame = document.createElement('div');
      frame.className = 'mermaid-frame';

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
        scale = Math.min(4, Math.max(0.5, Math.round(next * 100) / 100));
        if (scale === 1) {
          svg.style.width = '';
          svg.style.height = '';
        } else {
          svg.style.width = Math.round(base.width * scale) + 'px';
          svg.style.height = Math.round(base.height * scale) + 'px';
        }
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
          setInlineScale(scale + (e.deltaY < 0 ? 0.25 : -0.25));
        },
        { passive: false }
      );

      diagram.addEventListener('click', () => {
        const sel = window.getSelection && window.getSelection();
        if (sel && String(sel).trim().length > 0) return;
        ensureLightbox().open(svg);
      });

      toolbar.append(btnOut, btnReset, btnIn, btnExpand);
      diagram.parentNode.insertBefore(frame, diagram);
      frame.append(toolbar, diagram);
    }

    function clearAnchorTimer() {
      if (anchorTimer !== null) {
        window.clearTimeout(anchorTimer);
        anchorTimer = null;
      }
    }

    ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((evt) => {
      window.addEventListener(evt, clearAnchorTimer, { passive: true });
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

    function schedulePostMermaidAnchorScroll(generation) {
      clearAnchorTimer();
      if (!getHashAnchorTarget()) return;
      window.requestAnimationFrame(() => {
        if (generation !== renderGeneration) return;
        scrollToHashAnchor();
      });
      anchorTimer = window.setTimeout(() => {
        anchorTimer = null;
        if (generation !== renderGeneration) return;
        const target = getHashAnchorTarget();
        if (!target) return;
        if (Math.abs(target.getBoundingClientRect().top - 24) > 24) {
          target.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
      }, 560);
    }

    hook.doneEach(function () {
      const generation = ++renderGeneration;
      clearAnchorTimer();
      if (lightbox) lightbox.close();
      const diagrams = [];
      window.mermaidReady
        .then((mermaid) => {
          if (generation !== renderGeneration) return;
          document.querySelectorAll('pre[data-lang="mermaid"]').forEach((block) => {
            const source = block.querySelector('code');
            if (!source) return;
            const diagram = document.createElement('pre');
            diagram.className = 'mermaid';
            diagram.textContent = source.textContent;
            block.replaceWith(diagram);
            diagrams.push(diagram);
          });
          if (
            generation === renderGeneration &&
            diagrams.some((diagram) => diagram.isConnected)
          ) {
            return mermaid.run({ nodes: diagrams }).then(() => {
              if (generation === renderGeneration) {
                diagrams.forEach(attachZoomControls);
                schedulePostMermaidAnchorScroll(generation);
              }
            });
          }
        })
        .catch((error) => {
          const renderWasCancelled =
            generation !== renderGeneration ||
            diagrams.every((diagram) => !diagram.isConnected);
          if (!renderWasCancelled) {
            console.error('failed to render Mermaid', error);
          }
        });
    });
  }

  window.$docsify = window.$docsify || {};
  window.$docsify.plugins = (window.$docsify.plugins || []).concat(renderMermaid);
})();
