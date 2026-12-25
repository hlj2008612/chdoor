/*
  Product page layout switch — review tool, not a feature.
  --------------------------------------------------------------------------
  Three arrangements of the same markup live in assets/css/europe-pdp.css,
  keyed on `data-variant` on the article. The default is `catalogue`, which is
  what the stylesheet ships and what a visitor gets.

  The other two exist so the owner can look at them side by side. They are
  selected only by an explicit `?layout=` parameter, so:
    - a visitor never sees the switch (the bar stays `hidden`)
    - a crawler never indexes a second arrangement of the same page
    - nothing here runs unless the URL says so, which keeps the page's script
      cost at zero for everyone else

  Unknown values fall back to the default rather than failing, because the
  parameter is hand-typed and a typo should not blank the page.
*/
(function () {
  var VARIANTS = ["catalogue", "plate", "editorial"];
  var DEFAULT = "catalogue";

  var article = document.querySelector("article.pdp[data-variant]");
  if (!article) return;

  var requested = null;
  try {
    requested = new URLSearchParams(window.location.search).get("layout");
  } catch (err) {
    requested = null;
  }
  if (!requested) return;

  var variant = VARIANTS.indexOf(requested) === -1 ? DEFAULT : requested;
  article.setAttribute("data-variant", variant);

  var bar = document.querySelector("[data-pdp-variant-bar]");
  if (!bar) return;

  bar.removeAttribute("hidden");
  var links = bar.querySelectorAll("[data-pdp-variant]");
  for (var i = 0; i < links.length; i += 1) {
    var link = links[i];
    if (link.getAttribute("data-pdp-variant") === variant) {
      link.setAttribute("aria-current", "true");
    } else {
      link.removeAttribute("aria-current");
    }
  }
})();
