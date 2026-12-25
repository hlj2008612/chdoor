/* Google Analytics bootstrap.
 *
 * This used to be an inline <script> in <head>:
 *
 *   <script>window.dataLayer=window.dataLayer||[];function gtag(){...}
 *   gtag('js',new Date());gtag('config','G-XXXX',{...});</script>
 *
 * Inline code forces `script-src 'unsafe-inline'` into the Content-Security
 * Policy for every page on the site, which defeats most of the point of having
 * a policy: any injected <script> would run too. Moving the bootstrap into a
 * real file lets `script-src` stay at `'self'` plus the tag manager host.
 *
 * The measurement id is passed through a data attribute instead of being baked
 * into the file, so the file is identical for every deployment and the id stays
 * in one place (data/analytics_settings.json).
 */
(function () {
  var el = document.currentScript;
  var id = el && el.getAttribute("data-gtag-id");
  if (!id) return;
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () {
    window.dataLayer.push(arguments);
  };
  window.gtag("js", new Date());
  window.gtag("config", id, { send_page_view: true });

  /* Conversion hook for confirmed actions only. Event names and parameter
     values are allowlisted here, and the payload is rebuilt from the allowlist
     so a caller can never pass form field values (name, email, phone, message
     or attachment names) into Google Analytics. With no measurement id this
     file is not loaded, so callers fall back to a no-op. */
  var allowedLeadMethods = {
    generate_lead: ["inquiry_form"],
  };
  window.ccdTrackEvent = function (name, params) {
    if (!Object.prototype.hasOwnProperty.call(allowedLeadMethods, name)) return false;
    var method = params && params.method;
    if (typeof method !== "string" || allowedLeadMethods[name].indexOf(method) === -1) return false;
    window.gtag("event", name, { method: method });
    return true;
  };
})();
