/**
 * Hero product carousel.
 *
 * The slides are stacked in a fixed 2:3 frame, so moving between a product
 * plate and a room plate never changes the page height. It is completely
 * optional: without this script the first slide is still the visible image.
 */
(() => {
  const roots = document.querySelectorAll("[data-pdp-carousel]");
  if (!roots.length) return;

  roots.forEach((root) => {
    const slides = Array.from(root.querySelectorAll("[data-carousel-slide]"));
    if (slides.length < 2) return;

    const dots = Array.from(root.querySelectorAll("[data-carousel-dot]"));
    const prev = root.querySelector("[data-carousel-prev]");
    const next = root.querySelector("[data-carousel-next]");
    const toggle = root.querySelector("[data-carousel-toggle]");
    const toggleIcon = root.querySelector("[data-carousel-toggle-icon]");
    const interval = Math.max(2500, parseInt(root.dataset.carouselInterval || "5000", 10) || 5000);
    const motionQuery = typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
    let index = Math.max(0, slides.findIndex((slide) => slide.classList.contains("is-active")));
    let timer = null;
    // Reduced-motion visitors start paused; clicking Play is an explicit opt-in.
    let userPaused = Boolean(motionQuery && motionQuery.matches);

    const show = (target) => {
      index = (target + slides.length) % slides.length;
      slides.forEach((slide, i) => {
        const active = i === index;
        slide.classList.toggle("is-active", active);
        slide.setAttribute("aria-hidden", active ? "false" : "true");
      });
      dots.forEach((dot, i) => {
        const active = i === index;
        dot.classList.toggle("is-active", active);
        dot.setAttribute("aria-current", active ? "true" : "false");
      });
    };

    const stop = () => {
      if (timer) {
        window.clearInterval(timer);
        timer = null;
      }
    };

    const start = () => {
      if (userPaused) return;
      stop();
      timer = window.setInterval(() => show(index + 1), interval);
    };

    const syncToggle = () => {
      if (!toggle) return;
      toggle.setAttribute("aria-pressed", userPaused ? "true" : "false");
      toggle.setAttribute("aria-label", userPaused ? "Play slideshow" : "Pause slideshow");
      if (toggleIcon) toggleIcon.textContent = userPaused ? "\u25B6" : "\u275A\u275A";
    };

    dots.forEach((dot, i) => {
      dot.addEventListener("click", () => {
        show(i);
        start();
      });
    });

    if (prev) {
      prev.addEventListener("click", () => {
        show(index - 1);
        start();
      });
    }

    if (next) {
      next.addEventListener("click", () => {
        show(index + 1);
        start();
      });
    }

    root.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") {
        show(index - 1);
        start();
      } else if (event.key === "ArrowRight") {
        show(index + 1);
        start();
      }
    });

    root.addEventListener("mouseenter", stop);
    root.addEventListener("mouseleave", start);
    root.addEventListener("focusin", stop);
    root.addEventListener("focusout", (event) => {
      if (!root.contains(event.relatedTarget)) start();
    });

    if (toggle) {
      toggle.addEventListener("click", () => {
        userPaused = !userPaused;
        syncToggle();
        if (userPaused) stop();
        else start();
      });
    }

    if (motionQuery) {
      const handleMotionPreference = (event) => {
        // Never start rotating when the system preference switches to reduce.
        // Switching back does not resume on its own; the visitor keeps control.
        if (event.matches) {
          userPaused = true;
          stop();
          syncToggle();
        }
      };
      if (typeof motionQuery.addEventListener === "function") {
        motionQuery.addEventListener("change", handleMotionPreference);
      } else if (typeof motionQuery.addListener === "function") {
        motionQuery.addListener(handleMotionPreference);
      }
    }

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stop();
      else start();
    });

    show(index);
    syncToggle();
    start();
  });
})();
