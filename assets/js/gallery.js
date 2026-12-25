/**
 * Product gallery thumbnail switching.
 *
 * Why this exists: product-detail.html rendered five
 * `<button aria-label="Preview product image">` elements with no click handler.
 * A button that does nothing is worse than an image that does nothing — a
 * keyboard user tabs into it, presses Enter, and the page ignores them. Either
 * the gallery works or the thumbnails are not buttons.
 *
 * The swap is deliberately simple: each thumbnail carries the URL of a single
 * large rendition in `data-gallery-full`, and clicking replaces the stage's
 * image with that one URL. Rebuilding a full srcset in JavaScript would mean
 * duplicating the width ladder that img.html already computed at build time,
 * and the extra bytes buy nothing — the visitor has already seen the thumbnail
 * and is asking for one specific picture.
 *
 * Without JavaScript nothing breaks: the thumbnails stay inert but the main
 * image and every product photo below the fold are still there. The template
 * only emits the button wrapper when a `data-gallery-full` value exists, so a
 * no-JS visitor sees plain images rather than dead controls.
 */
(function () {
  "use strict";

  var galleries = document.querySelectorAll("[data-gallery]");
  if (!galleries.length) return;

  Array.prototype.forEach.call(galleries, function (gallery) {
    var stage = gallery.querySelector("[data-gallery-stage]");
    var thumbs = gallery.querySelectorAll("[data-gallery-full]");
    if (!stage || !thumbs.length) return;

    function activate(thumb) {
      var full = thumb.getAttribute("data-gallery-full");
      if (!full) return;

      var img = stage.querySelector("img");
      var alt = thumb.getAttribute("data-gallery-alt") || "";

      if (img) {
        // The stage keeps the same box; only the source changes, so the
        // layout does not jump between thumbnails of different aspect ratios.
        //
        // `img.html` wraps every rendition in <picture><source type="image/webp">.
        // Setting `img.src` alone therefore does nothing visible: the <source>
        // still matches and the browser keeps showing the original image. That
        // was the shipped bug — aria-pressed flipped, the picture did not. The
        // <source> elements have to go before the swap can land.
        var picture = img.parentNode;
        if (picture && picture.nodeName === "PICTURE") {
          var sources = picture.querySelectorAll("source");
          Array.prototype.forEach.call(sources, function (source) {
            source.removeAttribute("srcset");
            source.parentNode.removeChild(source);
          });
        }
        img.removeAttribute("srcset");
        img.removeAttribute("sizes");
        // The stage no longer forces one landscape box: each photograph keeps
        // its own proportions, and the inline `style="aspect-ratio:W/H"` that
        // img.html wrote describes the image that was on screen a moment ago.
        // Left in place it would stretch the incoming photo — a portrait door
        // squeezed into the previous landscape frame. Drop the old reservation
        // with the old intrinsic size and let the browser measure the new file.
        img.removeAttribute("width");
        img.removeAttribute("height");
        img.style.removeProperty("aspect-ratio");
        // The listener goes on before the source changes: a cached file can fire
        // `load` before the line after it runs, and the reservation would then be
        // lost again.
        img.addEventListener("load", function () {
          if (img.naturalWidth && img.naturalHeight) {
            img.style.aspectRatio = img.naturalWidth + " / " + img.naturalHeight;
          }
        }, { once: true });
        img.setAttribute("src", full);
        img.setAttribute("alt", alt);
      } else {
        var replacement = document.createElement("img");
        replacement.setAttribute("src", full);
        replacement.setAttribute("alt", alt);
        replacement.setAttribute("decoding", "async");
        stage.appendChild(replacement);
      }

      Array.prototype.forEach.call(thumbs, function (other) {
        other.setAttribute("aria-pressed", other === thumb ? "true" : "false");
      });
    }

    Array.prototype.forEach.call(thumbs, function (thumb) {
      thumb.addEventListener("click", function () {
        activate(thumb);
      });
    });

    // The first thumbnail is the image already on screen.
    if (thumbs[0]) thumbs[0].setAttribute("aria-pressed", "true");
  });
})();
