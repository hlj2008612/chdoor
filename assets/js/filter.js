/**
 * Product category filter.
 *
 * The design export shipped a filter bar of five pills that all read "All" and
 * filtered nothing, while the category cards above the grid linked to
 * /products/?category=<slug>#product-grid — a URL no code read. So the page
 * advertised filtering in two places and implemented it in neither.
 *
 * This builds the bar from the products actually rendered, applies the
 * category from the URL on load, and — because those category cards are real
 * links to this same page — takes their click over instead of paying for a
 * full page load to show four cards in a different arrangement.
 *
 * Three contracts hold everything together:
 *
 *   1. No href is changed. The link is the no-JS behaviour and the shareable
 *      deep link; interception happens at click time, never in the markup.
 *   2. The URL is the single source of truth for the filter state. `apply()`
 *      only touches the DOM, `writeURL()` only touches history, and `popstate`
 *      reads the state back out of the URL.
 *   3. Every product stays in the DOM — filtering only sets `hidden` — so the
 *      list stays complete for search engines and for a visitor who never
 *      clicks anything.
 */
(() => {
  const row = document.querySelector("[data-product-filters]");
  const grid = document.querySelector("[data-product-grid]") || document.querySelector(".json-module.module-product-grid .json-grid");
  if (!row || !grid) return;

  const cards = Array.from(grid.querySelectorAll("[data-product-category]"));
  if (cards.length === 0) return;

  const empty = document.querySelector("[data-product-filters-empty]");
  const status = document.querySelector("[data-product-filters-status]");

  // The section is the focus and scroll target rather than the grid: it is the
  // anchor these cards already link to (#product-grid), so it carries the
  // sticky-header clearance and the "where did I land" meaning.
  const section = document.getElementById("product-grid") || grid;

  // "modern-minimalist-doors" -> "Modern Minimalist Doors". This is a fallback
  // only: the grid emits a slug→title map (data/product_categories.yaml) that
  // the pills prefer, so they read the authored titles ("Flush & Minimal Doors")
  // rather than a mechanical capitalisation of the slug.
  const humanise = (slug) =>
    slug
      .split("-")
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");

  // slug→title labels emitted by layouts/partials/page-modules.html, so the
  // pills match data/product_categories.yaml instead of the humanised slug.
  const labelsNode = document.querySelector("script[data-filter-labels]");
  const labels = {};
  if (labelsNode) {
    try {
      Object.assign(labels, JSON.parse(labelsNode.textContent));
    } catch (error) {
      // Invalid JSON is a non-fatal degradation: pills fall back to humanise().
    }
  }
  const titleFor = (slug) => labels[slug] || humanise(slug);

  // A category is only worth a button when at least one card carries it.
  const counts = new Map();
  for (const card of cards) {
    const slug = card.dataset.productCategory;
    if (!slug) continue;
    counts.set(slug, (counts.get(slug) || 0) + 1);
  }

  const buttons = [];
  const makeButton = (slug, label) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "json-filter-pill";
    button.dataset.filterSlug = slug;
    button.textContent = label;
    button.setAttribute("aria-pressed", "false");
    return button;
  };

  const all = makeButton("", `All (${cards.length})`);
  all.setAttribute("aria-pressed", "true");
  buttons.push(all);
  row.append(all);

  for (const [slug, count] of [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const button = makeButton(slug, `${titleFor(slug)} (${count})`);
    buttons.push(button);
    row.append(button);
  }

  // Title text without the trailing " (3)" count, for the spoken summary.
  const labelFor = (slug) => {
    if (!slug) return "all products";
    const button = buttons.find((candidate) => candidate.dataset.filterSlug === slug);
    return button ? button.textContent.replace(/\s*\(\d+\)$/, "") : titleFor(slug);
  };

  let current = null;

  const writeURL = (slug, replace, hash) => {
    // Built from the live URL, so a #product-grid the visitor arrived with
    // survives a filter change and a reload still lands on the grid. When the
    // click came from a link, its own hash wins: the address bar then reads
    // exactly what a native navigation would have produced.
    const url = new URL(location.href);
    if (slug) url.searchParams.set("category", slug);
    else url.searchParams.delete("category");
    if (hash !== undefined) url.hash = hash;
    const next = url.pathname + url.search + url.hash;
    if (next === location.pathname + location.search + location.hash) return;
    // `/products/` with no `category` is the All state — the parameter is
    // deleted rather than emptied, so the address bar stays the URL the
    // footer's "All Products" link already uses.
    history[replace ? "replaceState" : "pushState"]({ productCategory: slug }, "", next);
  };

  const apply = (slug, options) => {
    const opts = options || {};
    let shown = 0;
    for (const card of cards) {
      const match = !slug || card.dataset.productCategory === slug;
      card.hidden = !match;
      // The card is an <article>; a link inside it must not stay tabbable when
      // the card is hidden, or a keyboard user lands on an invisible control.
      for (const link of card.querySelectorAll("a[href]")) {
        if (match) link.removeAttribute("tabindex");
        else link.setAttribute("tabindex", "-1");
      }
      if (match) shown += 1;
    }
    for (const button of buttons) {
      button.setAttribute("aria-pressed", button.dataset.filterSlug === slug ? "true" : "false");
    }
    if (empty) empty.hidden = shown > 0;
    row.dataset.activeFilter = slug;
    current = slug;

    if (!opts.fromHistory) writeURL(slug, !!opts.replace, opts.hash);

    // Announced on change only: the first apply describes the page the visitor
    // just loaded, which the title and the URL already say.
    if (status && !opts.silent) {
      status.textContent =
        shown === 0
          ? "No products match that filter."
          : slug
            ? `Showing ${shown} of ${cards.length} products in ${labelFor(slug)}.`
            : `Showing all ${cards.length} products.`;
    }

    // A category card above the grid just stopped being a navigation, so the
    // result has to be reachable from where the click happened. Pills keep
    // their own focus — that is how a segmented control behaves — and the live
    // region does the talking.
    if (opts.focusGrid) {
      if (!section.hasAttribute("tabindex")) section.setAttribute("tabindex", "-1");
      section.focus({ preventScroll: true });
      // Scrolling is decided by what the visitor can already see, not by a
      // fixed rule. Three conditions together mean "the page does not need to
      // move": the pressed card is on screen, it sits above the results, and
      // some of the results are on screen too. On a laptop all three hold —
      // the cards and the first row of products are visible together — so any
      // movement would throw the cards out of view, and changing category
      // again would mean scrolling back up first. That is the bug this fixes.
      //
      // Any one of the three failing means the visitor has nothing to look at:
      // a footer category link sits BELOW the grid, and on a phone the cards
      // are near the top while the grid is still under the fold. Both fall
      // through to `nearest`, which moves as little as it can while bringing
      // the results into view — and since the pills live at the top of that
      // section, the filter control arrives with them.
      //
      // `html { scroll-padding-top: 96px }` clears the 76px sticky header for
      // this and for the no-JS anchor. No `behavior` argument on purpose:
      // `auto` obeys the CSS, so html{scroll-behavior:smooth} animates it and
      // the reduced-motion block turns it back into a jump. Hard-coding
      // "smooth" would bypass that.
      const sectionRect = section.getBoundingClientRect();
      const originRect = opts.origin ? opts.origin.getBoundingClientRect() : null;
      const originSeen = Boolean(originRect) && originRect.top >= 0 && originRect.top < window.innerHeight;
      const originAbove = originRect ? originRect.top < sectionRect.top : true;
      // 40px of slack: a sliver of the band peeking under the fold is not
      // enough to read a result from, but it does mean the page is close.
      const resultsSeen = sectionRect.top < window.innerHeight - 40 && sectionRect.bottom > 0;

      if (!(originSeen && originAbove && resultsSeen)) {
        section.scrollIntoView({ block: "nearest" });
      }
    }
  };

  /* These links point at this very page. On /products/ we take the click over
     instead of reloading the page the filter stands on. Anything else — a
     modified or middle click, a link that leaves this page, a product card
     pointing at a detail page — keeps the browser's own behaviour, and with
     this script absent these links are exactly what they always were. */
  const normalisePath = (path) => path.replace(/index\.html$/, "");
  const linkState = (link) => {
    if (link.target && link.target !== "_self") return null;
    if (link.hasAttribute("download")) return null;
    if ((link.getAttribute("rel") || "") === "external") return null;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin) return null;
    if (normalisePath(url.pathname) !== normalisePath(location.pathname)) return null;
    const slug = url.searchParams.get("category") || "";
    // Only slugs this grid can actually show; anything else falls through to a
    // normal navigation, which strips it on load.
    return counts.has(slug) ? { slug, hash: url.hash } : null;
  };

  document.addEventListener("click", (event) => {
    if (event.defaultPrevented) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!link) return;
    const state = linkState(link);
    if (!state) return;
    event.preventDefault();
    apply(state.slug, { focusGrid: true, hash: state.hash, origin: link });
  });

  window.addEventListener("popstate", () => {
    const requested = new URLSearchParams(location.search).get("category") || "";
    // fromHistory: the URL already says this, so writing it back would replace
    // the very entry the browser is restoring.
    apply(counts.has(requested) ? requested : "", { fromHistory: true });
  });

  row.addEventListener("click", (event) => {
    const button = event.target.closest("[data-filter-slug]");
    if (!button) return;
    const slug = button.dataset.filterSlug || "";
    if (slug === current) return; // no duplicate history entry
    apply(slug);
  });

  // The bar is a real control now, so reveal it.
  row.hidden = false;

  /* replaceState, never pushState: this entry already exists — the visitor
     arrived on it from a category card or a footer link. An unknown slug is
     stripped so the address bar cannot claim a filter the grid is not showing,
     which also covers a stale bookmark of a category whose last product was
     removed. */
  const requested = new URLSearchParams(location.search).get("category") || "";
  apply(counts.has(requested) ? requested : "", { replace: true, silent: true });
})();
