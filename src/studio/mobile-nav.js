// Elvan Navil Studio's mobile binding, with a cleanup for React breakpoint changes.
export function bindStudioMobile(normPath) {
  var sidebar = document.getElementById('app-sidebar');
  var pill = sidebar?.querySelector('.mobile-nav-pill');
  var track = pill?.parentElement;
  if (!track || track.dataset.floatingNavBound) return;
  track.dataset.floatingNavBound = '1';

  const listeners = new AbortController();
  const listenerOptions = { signal: listeners.signal };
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
      var mainEl = document.getElementById('app-main-content');
      if (mainEl && mainEl.scrollTop > 24) {
        mainEl.scrollTo({ top: 0, behavior: 'smooth' });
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
    link.addEventListener('pointerleave', function () {
      delete link.dataset.tipSuppressed;
    }, listenerOptions);
  });

  function visibleLinks() {
    return links.filter(function (link) { return link.offsetWidth > 0; });
  }

  function positionPill(link, fingerCoord) {
    if (!track.clientWidth || !track.clientHeight || !link) return undefined;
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
    return visibleLinks().reduce(function (nearest, link) {
      var rect = link.getBoundingClientRect();
      var distance = Math.abs(clientX - rect.left - rect.width / 2);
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
  }, listenerOptions);
  track.addEventListener('pointermove', function (event) {
    if (!gesture || gesture.id !== event.pointerId) return;
    if (!gesture.dragging) {
      var delta = Math.abs(event.clientX - gesture.startX);
      if (delta < 8) return;
      gesture.dragging = true;
      track.dataset.dragging = 'true';
      try {
        track.setPointerCapture(event.pointerId);
      } catch (e) {}
    }
    var hovered = nearestLink(event.clientX, event.clientY);
    if (hovered) {
      commitVisualTab(hovered, event.clientX);
    }
  }, listenerOptions);
  window.addEventListener('pointerup', function (event) { endGesture(event, false); }, listenerOptions);
  window.addEventListener('pointercancel', function (event) { endGesture(event, true); }, listenerOptions);
  track.addEventListener('lostpointercapture', function (event) {
    if (event.target === track) endGesture(event, true);
  }, listenerOptions);
  track.addEventListener('dragstart', function (event) {
    event.preventDefault();
  }, listenerOptions);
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
      var mainEl = document.getElementById('app-main-content');
      if (mainEl && mainEl.scrollTop > 24) {
        mainEl.scrollTo({ top: 0, behavior: 'smooth' });
      }
      syncPill();
    }
  }, {capture: true, ...listenerOptions});

  sidebar.addEventListener('elvan:nav-cancel', function (event) {
    if (pendingLink !== event.target || gesture) return;
    cancelPendingNav();
    syncPill();
  }, listenerOptions);
  sidebar.addEventListener('elvan:nav-change', function () {
    var selected = visibleLinks().find(function (link) { return link.classList.contains('active'); });
    if (lastSelected && selected && lastSelected !== selected && pendingLink !== selected) pulseTravel();
    pendingLink = null;
    lastSelected = selected;
    syncPill();
  }, listenerOptions);
  var resizeObserver = new ResizeObserver(syncPill);
  resizeObserver.observe(track);
  lastSelected = visibleLinks().find(function (link) { return link.classList.contains('active'); });
  syncPill();
  return function releaseStudioMobile() {
    cancelPendingNav();
    gesture = null;
    listeners.abort();
    resizeObserver.disconnect();
    delete track.dataset.floatingNavBound;
    delete track.dataset.pressing;
    delete track.dataset.dragging;
    delete track.dataset.traveling;
    delete pill.dataset.ready;
    pill.style.removeProperty('--pill-width');
    pill.style.removeProperty('--pill-height');
    pill.style.removeProperty('--pill-x');
    pill.style.removeProperty('--pill-y');
  };
}
