// Adapted from ElvanNavilStudio packages/navil-ui/shell-runtime.js.
// React handles page changes locally. See NOTICE and LICENSE.
export function initializeNavilShell() {
  if (window.__elvanShellInit) return;
  window.__elvanShellInit = true;

  var configuration = document.getElementById('app-shell')?.dataset;
  var MAIN_LEVEL_PATHS = JSON.parse(configuration?.rootPaths || '[]');
  function normPath(p) {
    return (p || '/').toLowerCase().replace(/\/$/, '') || '/';
  }

  function matchesNavLink(link, path) {
    if (normPath(link.pathname) === path) return true;
    return (link.dataset.navPrefixes || '').split(' ').some(function (prefix) {
      return prefix && (path === prefix || path.startsWith(prefix + '/'));
    });
  }

  function getSavedTheme() {
    try { return localStorage.getItem('theme') || 'auto'; } catch (e) { return 'auto'; }
  }

  function syncActiveNavItems(pathname, rootDoc) {
    var doc = rootDoc || document;
    var p = normPath(pathname);
    var isMain = MAIN_LEVEL_PATHS.indexOf(p) !== -1;
    var sidebar = doc.getElementById('app-sidebar');
    if (sidebar) sidebar.classList.toggle('mobile-hidden-nav', !isMain);
    var main = doc.getElementById('app-main-content');
    if (main) {
      main.classList.toggle('no-bottom-nav', !isMain);
      main.classList.toggle('mobile-full-width', !isMain);
    }
    if (!sidebar) return;

    sidebar.querySelectorAll('[data-nav-key]').forEach(function (link) {
      var active = matchesNavLink(link, p);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
      link.classList.remove('nav-preview');
      link.classList.toggle('active', active);
      var badge = link.querySelector('.nav-badge');
      if (badge) badge.classList.toggle('is-active-badge', active);
    });
    sidebar.dispatchEvent(new CustomEvent('elvan:nav-change', { detail: p }));
  }

  function applyTheme(next, rootDoc) {
    var doc = rootDoc || document;
    try { localStorage.setItem('theme', next); } catch (e) {}
    var effective = next === 'auto'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : next;
    doc.documentElement.setAttribute('data-theme', effective);
    doc.documentElement.setAttribute('data-theme-mode', next);

    if (doc === document && configuration?.embeddedAppId && window.parent !== window) {
      window.parent.postMessage({ type: 'IFRAMETHEMECHANGE', appId: configuration.embeddedAppId, isDark: effective === 'dark' }, '*');
    }

    doc.querySelectorAll('[data-theme-choice]').forEach(function (el) {
      var choice = el.getAttribute('data-theme-choice');
      el.classList.toggle('active', choice === next);
      el.classList.toggle('selected', choice === next);
      if (el.matches('button')) el.setAttribute('aria-pressed', String(choice === next));
    });
  }

  function bindFloatingNav() {
    var sidebar = document.getElementById('app-sidebar');
    var pill = sidebar?.querySelector('.mobile-nav-pill');
    var track = pill?.parentElement;
    if (!track || track.dataset.floatingNavBound) return;
    track.dataset.floatingNavBound = '1';

    var mobile = window.matchMedia('(max-width: 768px)');
    var links = Array.from(track.querySelectorAll('a[data-nav-key]'));
    var gesture = null;
    var pendingLink = null;
    var travelTimer = 0;
    var bypassDeferredNav = false;
    var suppressNativeClickLink = null;
    var suppressNativeClickUntil = 0;
    var lastSelected = null;

    function pulseTravel() {
      if (travelTimer) clearTimeout(travelTimer);
      track.dataset.traveling = 'true';
      travelTimer = window.setTimeout(function () {
        travelTimer = 0;
        delete track.dataset.traveling;
      }, 150);
    }

    function cancelPendingNav() {
      if (travelTimer) {
        clearTimeout(travelTimer);
        travelTimer = 0;
      }
      pendingLink = null;
      delete track.dataset.traveling;
      links.forEach(function (el) { el.classList.remove('nav-preview'); });
    }

    function commitVisualTab(link, dragClientX) {
      if (!link) return;
      pendingLink = link;
      links.forEach(function (el) { el.classList.toggle('nav-preview', el === link); });
      positionPill(link, dragClientX);
    }

    function triggerImmediateNav(link, suppressSourceLink) {
      if (!link) return;
      var href = link.getAttribute('href') || '/';
      var destPath = normPath(href);
      if (destPath === normPath(window.location.pathname)) {
        cancelPendingNav();
        if (suppressSourceLink) {
          suppressNativeClickLink = suppressSourceLink;
          suppressNativeClickUntil = performance.now() + 260;
        }
        if (window.scrollY > 24) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        syncPill();
        return;
      }

      if (suppressSourceLink) {
        suppressNativeClickLink = suppressSourceLink;
        suppressNativeClickUntil = performance.now() + 260;
      }
      bypassDeferredNav = true;
      link.click();
    }


    links.forEach(function (link) {
      var label = link.querySelector('.label');
      if (!label) return;
      label.id = 'nav-label-' + link.dataset.navKey;
      link.setAttribute('aria-labelledby', label.id);
      link.addEventListener('pointerleave', function () {
        delete link.dataset.tipSuppressed;
      });
    });

    function visibleLinks() {
      return links.filter(function (link) { return link.offsetWidth > 0; });
    }

    function positionPill(link, fingerCoord) {
      if (!track.clientWidth || !track.clientHeight || !link) return undefined;
      if (!mobile.matches) {
        var trackH = track.clientHeight;
        var pillWidth = Math.max(1, link.offsetWidth);
        var pillLeft = link.offsetLeft;
        var pillHeight = Math.max(1, link.offsetHeight);
        var pillTop = link.offsetTop;
        if (fingerCoord !== undefined) {
          var trackRectV = track.getBoundingClientRect();
          var scaleY = trackH > 0 && trackRectV.height > 0 ? trackRectV.height / trackH : 1;
          var localY = (fingerCoord - trackRectV.top) / scaleY;
          pillTop = Math.max(0, Math.min(trackH - pillHeight, localY - pillHeight / 2));
        } else {
          pillTop = Math.max(0, Math.min(trackH - pillHeight, pillTop));
        }
        pill.style.setProperty('--pill-x', pillLeft + 'px');
        pill.style.setProperty('--pill-y', pillTop + 'px');
        pill.style.setProperty('--pill-width', pillWidth + 'px');
        pill.style.setProperty('--pill-height', pillHeight + 'px');
        pill.dataset.ready = 'true';
        return pillTop;
      }
      var trackWidth = track.clientWidth;
      var overlap = 4;
      var width = link.offsetWidth + overlap * 2;
      var left = link.offsetLeft - overlap;
      if (fingerCoord !== undefined) {
        var trackRect = track.getBoundingClientRect();
        var scaleX = trackWidth > 0 && trackRect.width > 0 ? trackRect.width / trackWidth : 1;
        var localX = (fingerCoord - trackRect.left) / scaleX;
        left = Math.max(-overlap, Math.min(trackWidth - width + overlap, localX - width / 2));
      } else {
        left = Math.max(-overlap, Math.min(trackWidth - width + overlap, left));
      }
      pill.style.setProperty('--pill-width', width + 'px');
      pill.style.removeProperty('--pill-height');
      pill.style.setProperty('--pill-x', left + 'px');
      pill.style.setProperty('--pill-y', '0px');
      pill.dataset.ready = 'true';
      return left;
    }

    function syncPill() {
      if (gesture) return;
      var visible = visibleLinks();
      var selected = visible.includes(pendingLink)
        ? pendingLink
        : visible.find(function (link) { return link.classList.contains('active'); });
      if (!selected) delete pill.dataset.ready;
      else positionPill(selected);
    }

    function nearestLink(clientX, clientY) {
      var isVertical = !mobile.matches;
      return visibleLinks().reduce(function (nearest, link) {
        var rect = link.getBoundingClientRect();
        var distance = isVertical
          ? Math.abs((clientY !== undefined ? clientY : rect.top) - rect.top - rect.height / 2)
          : Math.abs(clientX - rect.left - rect.width / 2);
        return !nearest || distance < nearest.distance ? { link: link, distance: distance } : nearest;
      }, null)?.link;
    }

    function endGesture(event, cancelled) {
      if (!gesture || gesture.id !== event.pointerId) return;
      var activeGesture = gesture;
      gesture = null;
      delete track.dataset.pressing;
      delete track.dataset.dragging;
      if (cancelled) {
        cancelPendingNav();
        syncPill();
        return;
      }
      var target = activeGesture.dragging
        ? nearestLink(event.clientX, event.clientY)
        : (activeGesture.downLink || nearestLink(event.clientX, event.clientY));
      if (!target) {
        syncPill();
        return;
      }
      var directAnchor = event.target && event.target.closest ? event.target.closest('a[data-nav-key]') : null;
      if (event.pointerType === 'mouse' && !activeGesture.dragging && activeGesture.downLink !== directAnchor) {
        cancelPendingNav();
        syncPill();
        return;
      }
      if (activeGesture.dragging) commitVisualTab(target);
      var isPrimaryDirectMouse = event.pointerType === 'mouse' && event.isPrimary && !activeGesture.dragging && directAnchor === target;
      if (!isPrimaryDirectMouse) triggerImmediateNav(target, activeGesture.downLink || target);
    }

    track.addEventListener('pointerdown', function (event) {
      if ((event.pointerType === 'mouse' && event.button !== 0) ||
          event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      var link = event.target.closest('a[data-nav-key]') || nearestLink(event.clientX, event.clientY);
      if (!link) return;
      link.dataset.tipSuppressed = 'true';
      suppressNativeClickLink = null;
      suppressNativeClickUntil = 0;
      gesture = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        downLink: link,
        dragging: false,
      };
      track.dataset.pressing = 'true';
      if (!link.classList.contains('active')) {
        commitVisualTab(link);
        pulseTravel();
      } else if (pendingLink) {
        cancelPendingNav();
        positionPill(link);
      }
    });
    track.addEventListener('pointermove', function (event) {
      if (!gesture || gesture.id !== event.pointerId) return;
      var isVertical = !mobile.matches;
      if (!gesture.dragging) {
        var delta = isVertical ? Math.abs(event.clientY - gesture.startY) : Math.abs(event.clientX - gesture.startX);
        if (delta < 8) return;
        gesture.dragging = true;
        track.dataset.dragging = 'true';
        try {
          track.setPointerCapture(event.pointerId);
        } catch (e) {}
      }
      var hovered = nearestLink(event.clientX, event.clientY);
      if (hovered) {
        commitVisualTab(hovered, isVertical ? event.clientY : event.clientX);
      }
    });
    var listeners = new AbortController();
    var listenerOptions = { signal: listeners.signal };
    window.addEventListener('pointerup', function (event) { endGesture(event, false); }, listenerOptions);
    window.addEventListener('pointercancel', function (event) { endGesture(event, true); }, listenerOptions);
    track.addEventListener('lostpointercapture', function (event) {
      if (event.target === track) endGesture(event, true);
    });
    track.addEventListener('dragstart', function (event) {
      event.preventDefault();
    });
    track.addEventListener('click', function (event) {
      if (bypassDeferredNav) {
        bypassDeferredNav = false;
        return;
      }
      var link = event.target.closest('a[data-nav-key]');
      if (suppressNativeClickLink && link === suppressNativeClickLink && performance.now() < suppressNativeClickUntil) {
        suppressNativeClickLink = null;
        suppressNativeClickUntil = 0;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.defaultPrevented || event.button !== 0 ||
          event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (!link) return;
      var href = link.getAttribute('href') || '/';
      var destPath = normPath(href);
      if (destPath === normPath(window.location.pathname)) {
        event.preventDefault();
        event.stopPropagation();
        if (window.scrollY > 24) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        syncPill();
      }
    }, true);

    sidebar.addEventListener('elvan:nav-cancel', function (event) {
      if (pendingLink !== event.target || gesture) return;
      cancelPendingNav();
      syncPill();
    });
    sidebar.addEventListener('elvan:nav-change', function () {
      var selected = visibleLinks().find(function (link) { return link.classList.contains('active'); });
      if (lastSelected && selected && lastSelected !== selected && pendingLink !== selected) pulseTravel();
      pendingLink = null;
      lastSelected = selected;
      syncPill();
    });
    var resizeObserver = new ResizeObserver(syncPill);
    resizeObserver.observe(track);
    mobile.addEventListener('change', syncPill, listenerOptions);
    sidebar.addEventListener('navil:disconnect', function () {
      listeners.abort();
      resizeObserver.disconnect();
      clearTimeout(travelTimer);
    }, { once: true });
    lastSelected = visibleLinks().find(function (link) { return link.classList.contains('active'); });
    syncPill();
  }

  function bindSegmentDrag(track) {
    if (track.dataset.segmentBound) return;
    track.dataset.segmentBound = '1';
    var options = Array.from(track.querySelectorAll('[data-theme-choice], [data-language-order], [data-lang-choice]'));
    if (options.length < 2) return;
    var pointer = null, startX = 0, startY = 0, startIndex = 0, dragged = false;
    function position(x) {
      var first = options[0].getBoundingClientRect();
      var value = startIndex + (x - startX) / first.width;
      return Math.max(0, Math.min(options.length - 1, value));
    }
    track.addEventListener('pointerdown', function (e) {
      if (!e.isPrimary || e.button !== 0) return;
      var hit = options.indexOf(e.target.closest('button'));
      if (hit < 0) return;
      dragged = false;
      pointer = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startIndex = hit;
    });
    track.addEventListener('pointermove', function (e) {
      if (pointer !== e.pointerId) return;
      if (!dragged) {
        var dx = Math.abs(e.clientX - startX);
        var dy = Math.abs(e.clientY - startY);
        if (dy > 4 && dy > dx) {
          clear();
          return;
        }
        if (dx <= 4 || dx <= dy) return;
        dragged = true;
        track.setPointerCapture(pointer);
        track.dataset.dragging = '';
      }
      track.style.setProperty('--segment-offset', position(e.clientX) * 100 + '%');
    });
    function clear() {
      pointer = null;
      delete track.dataset.dragging;
      track.style.removeProperty('--segment-offset');
    }
    track.addEventListener('pointerup', function (e) {
      if (pointer !== e.pointerId) return;
      var target = options[Math.round(position(e.clientX))];
      clear();
      if (dragged) target.click();
    });
    track.addEventListener('pointercancel', clear);
    track.addEventListener('lostpointercapture', clear);
    track.addEventListener('click', function (e) {
      if (!dragged || !e.detail) return;
      dragged = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
  }

  function setSidebarPopupOpen(trigger, open) {
    var popup = document.getElementById(trigger.getAttribute('aria-controls'));
    if (!popup) return;
    if (open) popup.querySelector('.preference-advanced[open]')?.removeAttribute('open');
    popup.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    trigger.classList.toggle('active-trigger', open);
  }

  function closeSidebarPopups() {
    document.querySelectorAll('[data-sidebar-popup] > [aria-expanded="true"]').forEach(function (trigger) {
      setSidebarPopupOpen(trigger, false);
    });
  }

  var sidebarPopupDismissalBound = false;
  function bindPersistentShellEvents() {
    bindFloatingNav();

    document.querySelectorAll('[data-sidebar-popup]').forEach(function (zone) {
      if (zone.dataset.bound) return;
      zone.dataset.bound = '1';
      var trigger = zone.querySelector('[aria-controls]');
      trigger.addEventListener('click', function () {
        var open = trigger.getAttribute('aria-expanded') === 'true';
        closeSidebarPopups();
        if (!open) setSidebarPopupOpen(trigger, true);
      });
      zone.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || trigger.getAttribute('aria-expanded') !== 'true') return;
        e.stopPropagation();
        setSidebarPopupOpen(trigger, false);
        trigger.focus();
      });
      zone.addEventListener('focusout', function (e) {
        if (e.relatedTarget && !zone.contains(e.relatedTarget)) setSidebarPopupOpen(trigger, false);
      });
    });

    if (!sidebarPopupDismissalBound) {
      sidebarPopupDismissalBound = true;
      document.addEventListener('pointerdown', function (e) {
        if (!e.target.closest('[data-sidebar-popup]')) closeSidebarPopups();
      });
    }

    document.querySelectorAll('#app-sidebar [data-theme-choice]').forEach(function (el) {
      if (el.dataset.themeBound) return;
      el.dataset.themeBound = '1';
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        var choice = el.getAttribute('data-theme-choice');
        if (choice) applyTheme(choice, document);
      });
    });
  }

  function bindPerPageMobileMenuAndThemes() {
    document.querySelectorAll('.settings-theme-slider-container, [data-preference-segment]').forEach(bindSegmentDrag);
    document.querySelectorAll('main [data-theme-choice], #mobile-menu-dropdown [data-theme-choice], #desktop-topbar-actions [data-theme-choice]').forEach(function (el) {
      if (el.dataset.themeBound) return;
      el.dataset.themeBound = '1';
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        var choice = el.getAttribute('data-theme-choice');
        if (choice) applyTheme(choice, document);
      });
    });

    var menuButtons = Array.from(document.querySelectorAll('[data-mobile-menu-trigger]'));
    var backdrop = document.getElementById('mobile-menu-backdrop');
    var dropdown = document.getElementById('mobile-menu-dropdown');
    var menuPanels = Array.from(dropdown?.querySelectorAll('[data-mobile-menu-panel]') || []);

    function showMobileMenuPanel(trigger) {
      menuButtons.forEach(function (button) {
        button.setAttribute('aria-expanded', String(button === trigger));
      });
      var panelId = trigger?.getAttribute('aria-controls');
      if (trigger) dropdown.querySelector('.preference-advanced[open]')?.removeAttribute('open');
      menuPanels.forEach(function (panel) { panel.hidden = panel.id !== panelId; });
      dropdown.classList.toggle('is-language-panel', panelId === 'mobile-language-panel');
    }

    function closeMobileMenu() {
      var trigger = menuButtons.find(function (button) { return button.getAttribute('aria-expanded') === 'true'; });
      menuButtons.forEach(function (button) { button.setAttribute('aria-expanded', 'false'); });
      if (!dropdown) {
        if (backdrop) {
          backdrop.classList.remove('is-entering', 'is-open', 'is-closing');
          backdrop.style.display = 'none';
        }
        return;
      }
      if (dropdown._elvanCloseTimer) {
        clearTimeout(dropdown._elvanCloseTimer);
        dropdown._elvanCloseTimer = 0;
      }
      var wasActive = dropdown.classList.contains('is-open') || dropdown.classList.contains('is-entering');
      if (!wasActive) {
        dropdown.classList.remove('is-closing');
        dropdown.style.display = 'none';
        showMobileMenuPanel(null);
        if (backdrop) {
          backdrop.classList.remove('is-entering', 'is-open', 'is-closing');
          backdrop.style.display = 'none';
        }
        return;
      }
      dropdown.classList.remove('is-entering', 'is-open');
      dropdown.classList.add('is-closing');
      trigger?.focus({ preventScroll: true });
      if (backdrop) {
        backdrop.classList.remove('is-entering', 'is-open');
        backdrop.classList.add('is-closing');
      }
      dropdown._elvanCloseTimer = window.setTimeout(function () {
        dropdown._elvanCloseTimer = 0;
        dropdown.classList.remove('is-closing', 'is-entering', 'is-open');
        dropdown.style.display = 'none';
        showMobileMenuPanel(null);
        if (backdrop) {
          backdrop.classList.remove('is-closing', 'is-entering', 'is-open');
          backdrop.style.display = 'none';
        }
      }, 145);
    }

    if (dropdown && backdrop && !dropdown.dataset.menuBound) {
      dropdown.dataset.menuBound = '1';
      menuButtons.forEach(function (button) {
        button.addEventListener('click', function (e) {
          e.stopPropagation();
          if (button.getAttribute('aria-expanded') === 'true') {
            closeMobileMenu();
            return;
          }
          if (dropdown._elvanCloseTimer) {
            clearTimeout(dropdown._elvanCloseTimer);
            dropdown._elvanCloseTimer = 0;
          }
          showMobileMenuPanel(button);
          if (dropdown.classList.contains('is-open')) return;
          dropdown.classList.remove('is-closing', 'is-open');
          dropdown.classList.add('is-entering');
          backdrop.classList.remove('is-closing', 'is-open');
          backdrop.classList.add('is-entering');
          dropdown.style.display = 'block';
          backdrop.style.display = 'block';
          void dropdown.offsetWidth;
          requestAnimationFrame(function () {
            if (!dropdown.classList.contains('is-entering')) return;
            dropdown.classList.remove('is-entering');
            dropdown.classList.add('is-open');
            backdrop.classList.remove('is-entering');
            backdrop.classList.add('is-open');
            dropdown.focus({ preventScroll: true });
          });
        });
      });
      backdrop.addEventListener('click', closeMobileMenu);
      [...menuButtons, dropdown].forEach(function (element) {
        element.addEventListener('keydown', function (e) {
          if (e.key !== 'Escape') return;
          if (!menuButtons.some(function (button) { return button.getAttribute('aria-expanded') === 'true'; })) return;
          e.preventDefault();
          closeMobileMenu();
        });
      });
    }
  }

  var mobileChrome = window.matchMedia('(max-width: 768px)');
  var chromeFrame = 0;
  var lastChromeScrollY = Math.max(0, window.scrollY);
  var lastChromeScrollAt = performance.now();
  var prevDownSpeed = 0;
  var fastDownTravel = 0;
  var chromeScrollStopTimer = 0;
  var suppressScrollHideUntil = 0;

  function canHideScrollChrome(shell) {
    if (!shell || !mobileChrome.matches) return false;
    if (shell.classList.contains('is-tab-swapping')) return false;
    if (window.scrollY <= 36) return false;
    if ((document.documentElement.scrollHeight - window.innerHeight) <= 48) return false;
    if (document.body.style.overflow === 'hidden') return false;
    var drop = document.getElementById('mobile-menu-dropdown');
    if (drop && (drop.classList.contains('is-open') || drop.classList.contains('is-entering') || drop.classList.contains('is-closing'))) return false;
    if (shell.querySelector(':scope > .writing-search-dock:not([hidden])')) return false;
    if (document.querySelector('dialog.writing-controls-sheet[open]')) return false;
    return true;
  }

  function setScrollChromeHidden(hidden) {
    var shell = document.getElementById('app-shell');
    if (!shell) return;
    if (hidden && !canHideScrollChrome(shell)) hidden = false;
    shell.toggleAttribute('data-scroll-chrome-hidden', hidden);
  }

  function resetScrollChromeState(suppressMs) {
    if (chromeScrollStopTimer) {
      clearTimeout(chromeScrollStopTimer);
      chromeScrollStopTimer = 0;
    }
    lastChromeScrollY = Math.max(0, window.scrollY);
    lastChromeScrollAt = performance.now();
    prevDownSpeed = 0;
    fastDownTravel = 0;
    if (suppressMs) {
      suppressScrollHideUntil = performance.now() + suppressMs;
    }
    setScrollChromeHidden(false);
  }

  function onChromeScroll() {
    queueMobileChrome();
    var shell = document.getElementById('app-shell');
    if (!shell) {
      resetScrollChromeState(0);
      return;
    }
    if (!mobileChrome.matches) {
      if (shell.hasAttribute('data-scroll-chrome-hidden')) {
        setScrollChromeHidden(false);
      }
      return;
    }
    var now = performance.now();
    var curY = Math.max(0, window.scrollY);
    var delta = curY - lastChromeScrollY;
    var dtMs = Math.max(8, now - lastChromeScrollAt);
    lastChromeScrollY = curY;
    lastChromeScrollAt = now;
    if (now < suppressScrollHideUntil) {
      prevDownSpeed = 0;
      fastDownTravel = 0;
      return;
    }

    if (chromeScrollStopTimer) clearTimeout(chromeScrollStopTimer);
    chromeScrollStopTimer = window.setTimeout(function () {
      chromeScrollStopTimer = 0;
      prevDownSpeed = 0;
      fastDownTravel = 0;
      setScrollChromeHidden(false);
    }, mobileChrome.matches ? 210 : 320);

    if (!canHideScrollChrome(shell)) {
      prevDownSpeed = 0;
      fastDownTravel = 0;
      setScrollChromeHidden(false);
      return;
    }

    // Scrolling UP -> never hide, restore immediately (matching Udukkai KMP).
    if (delta < -2) {
      prevDownSpeed = 0;
      fastDownTravel = 0;
      setScrollChromeHidden(false);
      return;
    }

    // Scrolling DOWN -> hide on accelerated/smooth downward scroll.
    if (delta > 0) {
      if (dtMs > 140) {
        prevDownSpeed = 0;
        fastDownTravel = 0;
      }
      var downSpeed = (delta / dtMs) * 1000;
      var speedGate = mobileChrome.matches ? 780 : 520;
      var accelGate = mobileChrome.matches ? 580 : 360;
      var isAccelerated = downSpeed >= speedGate ||
        (downSpeed >= accelGate && prevDownSpeed >= 180 && downSpeed > prevDownSpeed * 1.12);
      if (isAccelerated) {
        fastDownTravel += delta;
        if (fastDownTravel >= 22 || (delta >= 24 && downSpeed >= speedGate)) {
          setScrollChromeHidden(true);
        }
      } else if (downSpeed < accelGate) {
        fastDownTravel = 0;
      }
      prevDownSpeed = downSpeed;
    }
  }

  function onChromeScrollEnd() {
    prevDownSpeed = 0;
    fastDownTravel = 0;
    if (chromeScrollStopTimer) {
      clearTimeout(chromeScrollStopTimer);
      chromeScrollStopTimer = 0;
    }
    setScrollChromeHidden(false);
    syncMobileChrome();
  }

  function hasContentUnderTopHeader(shell) {
    if (window.scrollY <= 4) return false;
    var header = shell.querySelector(':scope > .mobile-topbar');
    var cutoff = (header ? header.getBoundingClientRect().bottom : 64) - 2;
    var body = document.querySelector('#app-main-content .main-content-body');
    if (!body) return false;
    var root = body.firstElementChild || body;
    var targets = root.querySelectorAll('h1, h2, h3, p, blockquote, img, .bento-card, .category-card, .store-app-card, .store-project-card, .dict-card, .about-card, .ms-hero-icon, .ms-hero-title, .variant-header-slot, .expand-pill, .quote-card, .art-card, .poem-card');
    for (var i = 0; i < targets.length; i++) {
      var el = targets[i];
      if (el.offsetHeight <= 0) continue;
      var r = el.getBoundingClientRect();
      if (r.height > 0 && r.bottom > 4 && r.top < cutoff) {
        return true;
      }
    }
    return false;
  }

  function hasContentUnderBottomChrome(shell, main) {
    var hasDock = Boolean(shell.querySelector(':scope > .writing-list-dock, :scope > .tool-mobile-dock'));
    var hasBottom = (main && !main.classList.contains('no-bottom-nav')) || hasDock;
    if (!hasBottom) return false;
    var threshold = hasDock ? 2 : 10;
    var moreBelow = (window.scrollY + window.innerHeight) < (document.documentElement.scrollHeight - threshold);
    return moreBelow;
  }

  function syncMobileChrome() {
    chromeFrame = 0;
    var shell = document.getElementById('app-shell');
    if (!shell) return;
    if (!mobileChrome.matches) {
      shell.removeAttribute('data-scroll-chrome-hidden');
      var desktopTopbar = shell.querySelector(':scope > .desktop-topbar');
      if (desktopTopbar) {
        var dtProgress = Math.min(1, Math.max(0, (window.scrollY - 8) / 44));
        desktopTopbar.style.setProperty('--desktop-title-opacity', String(1 - dtProgress));
        desktopTopbar.style.setProperty('--desktop-title-offset', (-8 * dtProgress) + 'px');
        desktopTopbar.classList.toggle('is-title-faded', dtProgress >= 0.85);
      }
      shell.toggleAttribute('data-desktop-scrolled', window.scrollY > 4);
      shell.removeAttribute('data-mobile-scrolled');
      shell.removeAttribute('data-mobile-bottom-fade');
      return;
    }
    shell.removeAttribute('data-desktop-scrolled');
    var header = shell.querySelector(':scope > .mobile-topbar');
    if (header) {
      var progress = Math.min(1, Math.max(0, (window.scrollY - 12) / 64));
      header.style.setProperty('--mobile-title-opacity', String(1 - progress));
      header.style.setProperty('--mobile-title-offset', (-8 * progress) + 'px');
    }
    var main = document.getElementById('app-main-content');
    var scrolledTop = hasContentUnderTopHeader(shell);
    var bottomNeeded = hasContentUnderBottomChrome(shell, main);
    shell.toggleAttribute('data-mobile-scrolled', scrolledTop);
    shell.toggleAttribute('data-mobile-bottom-fade', bottomNeeded);
  }

  function queueMobileChrome() {
    if (!chromeFrame) {
      chromeFrame = window.requestAnimationFrame(syncMobileChrome);
    }
  }

  window.addEventListener('scroll', onChromeScroll, { passive: true });
  window.addEventListener('scrollend', onChromeScrollEnd, { passive: true });
  window.addEventListener('resize', syncMobileChrome);
  mobileChrome.addEventListener('change', function () {
    resetScrollChromeState(0);
    syncMobileChrome();
  });
  window.addEventListener('pageshow', function () {
    resetScrollChromeState(160);
    syncMobileChrome();
  });

  function refreshShell() {
    configuration = document.getElementById('app-shell')?.dataset;
    MAIN_LEVEL_PATHS = JSON.parse(configuration?.rootPaths || '[]');
    syncActiveNavItems(window.location.pathname, document);
    applyTheme(getSavedTheme(), document);
    bindPersistentShellEvents();
    bindPerPageMobileMenuAndThemes();
    syncMobileChrome();
    queueMobileChrome();
  }

  window.addEventListener('navil:refresh', refreshShell);
  refreshShell();

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
    if (getSavedTheme() === 'auto') applyTheme('auto', document);
  });
}
