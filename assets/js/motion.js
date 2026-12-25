/**
 * Scroll-driven motion: reveal-on-scroll and the product-card tilt.
 *
 * Both effects are enhancements and both are built so that the page is already
 * complete without them:
 *
 * 1. Nothing is hidden by CSS alone. The hidden state only exists under
 *    `html.has-reveal`, a class this script adds itself, and only on elements
 *    that carry `data-reveal`, an attribute this script also adds itself. A
 *    no-JS visitor (or a failed request for this file) gets every element at
 *    its natural opacity — there is no state in which the page is blank.
 * 2. Elements already inside the first viewport at init are never given the
 *    hidden state at all. That covers the largest contentful paint element on
 *    every page: it is never faded in, so the metric is untouched.
 * 3. Every animated property is compositor-friendly. The reveal moves the
 *    independent `translate` property (not `transform`), which is why it can
 *    run on the same card that the hover lift and the tilt already drive
 *    through `transform` — three motions, two properties, no overwriting.
 *
 * Reduced motion: site.css neutralises CSS animation and transition globally,
 * but this script also refuses to run at all, because an IntersectionObserver
 * that keeps adding attributes for transitions that never play is pure cost.
 */
(() => {
  "use strict";

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (reduceMotion.matches) return;

  const root = document.documentElement;

  /* ---- Scroll reveal ---------------------------------------------------
     The selectors are the repeated row-level objects: a section statement, a
     card, a split column, a FAQ row, a swatch. Revealing the grid container
     instead of its children would animate one large block and lose the
     stagger, which is the part that reads as "the page unfolding".
     Hero copy is excluded: it already has its own load-time stagger in
     site.css, and running both would fade the same text twice. */
  const REVEAL_SELECTOR = [
    ".json-section-head",
    ".json-card",
    ".json-split-copy",
    ".json-split-media",
    ".json-mini-feature",
    ".json-faq-item",
    ".json-swatch",
    ".json-grid-media .json-media",
    ".pdp-mosaic-media",
    ".pdp-mosaic-copy",
    ".pdp-collection-head",
    ".pdp-collection-item",
    ".pdp-closing-inner",
  ].join(",");
  const STAGGER_STEP = 45; // ms between siblings of one row
  const STAGGER_MAX = 4; // cap, so a 12-card grid is not 540ms long
  const REVEAL_CLEANUP = 720; // ms; >= --dur-reveal + the largest stagger

  const candidates = Array.from(document.querySelectorAll(REVEAL_SELECTOR)).filter(
    (el) => !el.closest(".json-module.is-hero") && !el.hasAttribute("data-reveal"),
  );

  if (candidates.length > 0 && "IntersectionObserver" in window) {
    root.classList.add("has-reveal");

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target;
          observer.unobserve(el);
          el.classList.add("is-revealed");
          // The attribute must outlive the transition and the stagger delay,
          // then go away: a revealed card keeps no residual hidden-state hook,
          // so a later hover or tilt cannot resurrect it.
          const delay = parseFloat(el.style.getPropertyValue("--reveal-delay")) || 0;
          window.setTimeout(() => {
            el.classList.remove("is-revealed");
            delete el.dataset.reveal;
            el.style.removeProperty("--reveal-delay");
          }, REVEAL_CLEANUP + delay);
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.05 },
    );

    const viewportH = window.innerHeight || root.clientHeight || 800;
    const seenPerParent = new Map();

    for (const el of candidates) {
      // Only elements entirely below the fold are hidden. A card straddling the
      // fold is visible right now, so hiding it would be a visible flash — it
      // simply joins the revealed state.
      if (el.getBoundingClientRect().top < viewportH) continue;

      const parent = el.parentElement;
      const seen = seenPerParent.get(parent) || 0;
      seenPerParent.set(parent, seen + 1);
      if (seen > 0) {
        el.style.setProperty(
          "--reveal-delay",
          `${Math.min(seen, STAGGER_MAX) * STAGGER_STEP}ms`,
        );
      }
      el.dataset.reveal = "";
      observer.observe(el);
    }
  }

  /* ---- Product-card tilt ------------------------------------------------
     Pointer-follow rotation on the product surfaces only. Three constraints
     shaped this:

     1. Coarse pointers are skipped entirely — a phone has no hover, and a tilt
        that sticks after a tap is worse than no tilt.
     2. The rectangle is measured once on pointerenter, not per move. Reading
        getBoundingClientRect() on every pointermove forces a layout flush per
        frame on a decelerating page; the card's own box does not change while
        the pointer is on it.
     3. The write is coalesced into one requestAnimationFrame and only touches
        two custom properties, so the browser does one style recalculation and
        one composite per frame instead of one per pointer event (a 240Hz mouse
        can emit far more moves than the display has frames). */
  /* Product cards are identified by the data the grid template already writes
     on them, not by a grid wrapper: `data-product-category` is emitted on every
     product-intro card in every section that renders one (material showcase,
     new-product launch, related-products band, the /products/ catalogue), while
     `[data-product-grid]` only exists on the one section type that happens to
     be called product-grid. Keying on the wrapper missed every card in
     production. The media test then keeps the icon strip and other text-only
     cards out: a tilt is an effect for a surface with a picture on it. */
  const TILT_SELECTOR = [
    ".json-card[data-product-category]",
    ".product-json-card",
    ".door-product-related-card",
  ].join(",");
  const MAX_TILT = 3; // degrees at the very edge; "slight" as specified

  if (window.matchMedia("(pointer: fine)").matches) {
    const tiltCards = document.querySelectorAll(TILT_SELECTOR);

    // Same opt-in discipline as the reveal: the CSS for the tilt lives under
    // this class, so a device that cannot drive it (or a script that never ran)
    // keeps the plain hover transform from site.css.
    if (tiltCards.length > 0) root.classList.add("has-tilt");

    for (const card of tiltCards) {
      let rect = null;
      let queued = false;
      let rx = 0;
      let ry = 0;

      const apply = () => {
        queued = false;
        card.style.setProperty("--tilt-rx", `${rx.toFixed(2)}deg`);
        card.style.setProperty("--tilt-ry", `${ry.toFixed(2)}deg`);
      };

      const schedule = () => {
        if (queued) return;
        queued = true;
        window.requestAnimationFrame(apply);
      };

      card.addEventListener("pointerenter", (event) => {
        if (event.pointerType && event.pointerType !== "mouse") return;
        rect = card.getBoundingClientRect();
        // While the pointer is on the card the transition is short, so the
        // surface tracks the cursor instead of lagging behind it.
        card.dataset.tilt = "on";
      });

      card.addEventListener(
        "pointermove",
        (event) => {
          if (event.pointerType && event.pointerType !== "mouse") return;
          if (!rect) rect = card.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          const px = (event.clientX - rect.left) / rect.width - 0.5;
          const py = (event.clientY - rect.top) / rect.height - 0.5;
          rx = -py * MAX_TILT * 2;
          ry = px * MAX_TILT * 2;
          schedule();
        },
        { passive: true },
      );

      const settle = () => {
        rect = null;
        rx = 0;
        ry = 0;
        schedule();
        // The long curve comes back only after the card has finished returning;
        // swapping it immediately would make the reset snap back.
        window.setTimeout(() => {
          delete card.dataset.tilt;
        }, 340);
      };

      card.addEventListener("pointerleave", settle);
      card.addEventListener("pointercancel", settle);
    }
  }
})();
