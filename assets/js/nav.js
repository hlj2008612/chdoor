/* Mobile navigation disclosure + header elevation state.
   Keeps the accessible contract the markup promises: aria-expanded mirrors the
   visual state, Escape closes the menu and returns focus to the toggle, and a
   click outside closes it. Without this script the menu simply stays open, so
   navigation never becomes unreachable.

   The header state is separate and equally optional: markup ships with
   data-header-state="top", which is the readable state over any hero. This
   script only adds the elevation the scrolled state draws; if it never runs the
   bar keeps the ribbon treatment and loses nothing but the hairline.

   Retraction is a second, orthogonal attribute rather than a third value of the
   first. The two answers are unrelated — a bar can be elevated and visible, or
   elevated and retracted, and folding them into one enum would make every new
   combination a rename. The CSS default with no script, no attribute and no
   transformed state is "bar visible", which is also the safe failure. */
(() => {
  const header = document.querySelector(".site-header");
  // Filled in by the header block below, called by the drawer so opening the
  // menu at the bottom of a long scroll cannot leave the bar off-screen.
  let revealHeader = () => {};

  // Scroll state first, and independent of the toggle: the header exists on
  // every page while the toggle only matters below the drawer breakpoint.
  if (header) {
    // Two thresholds, not one. A single `scrollY > 8` flips the state on every
    // one-pixel jitter around the boundary; the 4px gap is hysteresis, so the
    // bar settles instead of flickering while the reader scrolls slowly.
    const ENTER = 8;
    const EXIT = 4;
    let state = "top";
    let queued = false;

    const sync = () => {
      queued = false;
      const y = window.scrollY || window.pageYOffset || 0;
      const next = state === "top" ? (y > ENTER ? "scrolled" : "top") : y > EXIT ? "scrolled" : "top";
      if (next === state) return;
      state = next;
      header.dataset.headerState = next;
    };

    /* ---- Retraction ----------------------------------------------------
       Down retracts, up reveals. Three rules make it feel deliberate instead
       of nervous:

       1. Travel accumulates before the state flips. A single scroll event can
          carry a 1px delta in either direction, so a raw up/down test flips the
          bar dozens of times while the reader pauses mid-flick. The elevation
          state already uses an 8/4px hysteresis pair for the same reason; here
          the bar moves 76px, so the threshold is an order of magnitude larger.
       2. Nothing hides near the top. Within the first screen the hero is the
          content and the bar is part of it; retracting there reads as the page
          breaking rather than as the reader diving in.
       3. An open drawer, a focused control inside the bar, or a reduced-motion
          preference all pin it visible. The first two are correctness — the
          menu and the tab order must never be off-screen. The third is because
          site.css:372-384 neutralises CSS animation and transition only; JS has
          to honour the preference itself, and a header that jumps without a
          transition is worse than one that never moves.
    */
    const REVEAL_AT = 96; // px of scroll before hiding is allowed at all
    const TRAVEL = 24; // px of same-direction travel before the state flips
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let hidden = false;
    let lastY = window.scrollY || window.pageYOffset || 0;
    let travel = 0;
    let gestureAt = -1e9;

    const setHidden = (next) => {
      if (next === hidden) return;
      hidden = next;
      header.dataset.headerHidden = String(next);
    };

    revealHeader = () => {
      travel = 0;
      lastY = window.scrollY || window.pageYOffset || 0;
      setHidden(false);
    };

    const pinned = () => {
      const nav = document.querySelector("[data-nav]");
      if (nav && nav.dataset.open === "true") return true;
      if (header.contains(document.activeElement)) return true;
      return reduceMotion.matches;
    };

    /* Only a gesture may retract the bar.
       Everything that moves the page without one — an in-page anchor, the End
       key, a restored scroll position, a scrollbar drag — also moves it by
       hundreds of pixels per frame, which a direction test cannot tell apart
       from a fast flick (measured: the End key emits 309/525/697px steps, i.e.
       exactly what a hard trackpad flick looks like). So the gate is on the
       source of the scroll, not on its size. Momentum after a finger lifts is
       the case that makes this more than a timestamp check: `touchend` stops
       `touchmove` while the page keeps coasting, so the state is held rather
       than forced — the bar finishes retracting, then stays where it is until
       the reader touches the screen again. */
    const GESTURE_WINDOW = 350;
    const SCROLL_KEYS = new Set([
      "ArrowDown",
      "ArrowUp",
      "PageDown",
      "PageUp",
      " ",
      "Spacebar",
    ]);
    const markGesture = () => {
      gestureAt = performance.now();
    };

    window.addEventListener("wheel", markGesture, { passive: true });
    window.addEventListener("touchmove", markGesture, { passive: true });
    window.addEventListener(
      "keydown",
      (event) => {
        // Home and End are destinations, not reading gestures: arriving at one
        // should present the page, not hide its navigation.
        if (event.key === "Home" || event.key === "End") {
          gestureAt = -1e9;
          revealHeader();
          return;
        }
        if (SCROLL_KEYS.has(event.key)) markGesture();
      },
      { passive: true },
    );

    const syncDirection = () => {
      const y = window.scrollY || window.pageYOffset || 0;
      const delta = y - lastY;
      lastY = y;

      if (pinned() || y <= REVEAL_AT) {
        revealHeader();
        return;
      }

      if (performance.now() - gestureAt > GESTURE_WINDOW) {
        travel = 0;
        return;
      }

      // A reversal spends the accumulated travel instead of flipping on it, so a
      // wobble around one position costs nothing.
      if ((delta > 0 && hidden) || (delta < 0 && !hidden)) travel = 0;
      else travel += Math.abs(delta);

      if (travel < TRAVEL) return;
      travel = 0;
      setHidden(delta > 0);
    };

    const onScroll = () => {
      if (queued) return;
      queued = true;
      window.requestAnimationFrame(() => {
        sync();
        syncDirection();
      });
    };

    sync();
    window.addEventListener("scroll", onScroll, { passive: true });
    // Restoring a scrolled page fires `pageshow` after the bfcache thaws, and a
    // resize can change which threshold applies. Both re-read the position
    // rather than trusting the cached state.
    window.addEventListener("pageshow", sync);
    window.addEventListener("pageshow", revealHeader);
    window.addEventListener("resize", sync, { passive: true });
    window.addEventListener("resize", revealHeader, { passive: true });
    // Tabbing into the bar must surface it whether or not the reader scrolls.
    header.addEventListener("focusin", revealHeader);
    // Leaving the reduced-motion preference only takes effect on the next
    // scroll; re-reading it here keeps the two in step.
    reduceMotion.addEventListener("change", revealHeader);
  }

  const toggle = document.querySelector("[data-nav-toggle]");
  const nav = document.querySelector("[data-nav]");
  if (!toggle || !nav) return;

  const label = toggle.querySelector(".nav-toggle-label");
  const setOpen = (open) => {
    toggle.setAttribute("aria-expanded", String(open));
    nav.dataset.open = String(open);
    if (label) label.textContent = open ? "Close" : "Menu";
    // The drawer opens downward from a bar that may itself be retracted; a menu
    // the reader cannot see is a dead end, so opening always surfaces the bar.
    if (open) revealHeader();
  };

  setOpen(false);

  toggle.addEventListener("click", () => {
    setOpen(toggle.getAttribute("aria-expanded") !== "true");
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (toggle.getAttribute("aria-expanded") !== "true") return;
    setOpen(false);
    toggle.focus();
  });

  document.addEventListener("click", (event) => {
    if (toggle.getAttribute("aria-expanded") !== "true") return;
    if (toggle.contains(event.target) || nav.contains(event.target)) return;
    setOpen(false);
  });

  // A resize into the desktop breakpoint must not leave a stale "open" state
  // that keeps the column layout collapsed. Must match the CSS drawer
  // breakpoint exactly — it moved from 900 to 1040 when the header became a
  // three-track grid, and a stale 901 here would leave a collapsed drawer on a
  // bar that is already horizontal.
  const desktop = window.matchMedia("(min-width: 1041px)");
  desktop.addEventListener("change", (event) => {
    if (event.matches) {
      toggle.setAttribute("aria-expanded", "false");
      nav.dataset.open = "false";
      if (label) label.textContent = "Menu";
    }
  });
})();
