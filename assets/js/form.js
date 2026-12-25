/* Inquiry form submission, plus the field-level validation UI.
   The submission path is unchanged: fetch + FormData, JSON response, one status
   line. What this file adds is the cheap half of validation — the browser already
   knows which fields are invalid (required, type=email), so instead of
   re-implementing the rules we listen for the native `invalid` event, cancel the
   bubble, and draw the answer ourselves.

   Everything it does is progressive: with no script the form falls back to the
   browser's own validation, which is uglier but correct. */
(function () {
  "use strict";

  var form = document.querySelector("[data-inquiry-form]");
  if (!form) return;

  var status = form.querySelector("[data-form-status]");
  var submit = form.querySelector('button[type="submit"]');
  var defaultLabel = submit ? submit.textContent : "";

  /* ---- Field-level messages ---------------------------------------------
     A field's message lives in the sibling [data-field-error] slot that the
     template emits inside every .json-form-field, so nothing is created at
     runtime and the layout never jumps because a node appeared.

     The wording comes from the control, not from a table of field names: valid
     controls are simply left alone; an empty required control gets its label
     back ("Full Name is required"), and a control that has a value but is still
     invalid gets the email-specific line only when it really is the email
     control. That keeps this working for the about/contact forms, whose field
     sets differ from the home page's. */

  function fieldOf(control) {
    return control.closest(".json-form-field");
  }

  function labelOf(control) {
    var field = fieldOf(control);
    if (!field) return "";
    var caption = field.querySelector(".json-form-label");
    if (!caption) return "";
    return caption.textContent.replace(/\*+\s*$/, "").trim();
  }

  function messageFor(control) {
    var label = labelOf(control);
    var subject = label || "This field";
    if (control.validity && control.validity.typeMismatch) {
      return "Please enter a valid " + (label || "value").toLowerCase() + ".";
    }
    if (control.validity && control.validity.valueMissing) {
      return subject + " is required.";
    }
    if (control.validity && control.validity.patternMismatch) {
      return subject + " does not look right.";
    }
    return "Please check " + (label || "this field") + " and try again.";
  }

  function clearField(control) {
    var field = fieldOf(control);
    if (!field) return;
    if (field.getAttribute("data-invalid") !== "true") return;
    field.removeAttribute("data-invalid");
    var slot = field.querySelector("[data-field-error]");
    if (slot) slot.textContent = "";
    if (control.id) control.removeAttribute("aria-describedby");
    control.removeAttribute("aria-invalid");
  }

  function markField(control, message) {
    var field = fieldOf(control);
    if (!field) return;
    var slot = field.querySelector("[data-field-error]");
    if (slot) {
      slot.textContent = message;
      if (slot.id) {
        control.setAttribute("aria-describedby", slot.id);
      }
    }
    control.setAttribute("aria-invalid", "true");
    /* Re-triggering the shake on a second submit needs the animation to
       restarted, and re-setting an attribute to the value it already holds does
       not restart it. Removing, forcing one reflow and re-adding does. That
       reflow is on a submit — a user gesture — never on a scroll or move frame,
       so it is outside the budget this page protects. */
    field.removeAttribute("data-invalid");
    void field.offsetWidth;
    field.setAttribute("data-invalid", "true");
  }

  form.addEventListener(
    "invalid",
    function (event) {
      var control = event.target;
      if (!control || !control.closest) return;
      /* The browser is about to paint its own bubble over our field. Cancel that
         and draw ours instead. The submission is already blocked after this
         point, so cancelling the bubble takes nothing away from correctness —
         and the browser still moves focus to this field, which is the behaviour
         we want, so nothing here calls focus(). */
      event.preventDefault();
      markField(control, messageFor(control));
    },
    true,
  );

  /* Clear on the way back out. input fires per keystroke but the handler exits
     immediately unless the field is actually marked, so the cost is one
     attribute read per keystroke on fields that are already fine. */
  form.addEventListener("input", function (event) {
    var control = event.target;
    if (control && control.closest) clearField(control);
  });

  form.addEventListener("change", function (event) {
    var control = event.target;
    if (control && control.closest) clearField(control);
  });

  /* The native invalid event does not fire for the enhanced combobox: select.js
     moves `required` off the real control, so validity() reports it as fine. That
     file owns its own reporting and writes into the same per-field slot; this
     listener only makes sure a stale message cannot outlive a successful submit. */
  function clearAll() {
    Array.prototype.forEach.call(form.querySelectorAll(".json-form-field"), function (field) {
      field.removeAttribute("data-invalid");
      var slot = field.querySelector("[data-field-error]");
      if (slot) slot.textContent = "";
    });
    Array.prototype.forEach.call(form.querySelectorAll("[aria-invalid]"), function (el) {
      el.removeAttribute("aria-invalid");
    });
  }

  function setStatus(message, tone) {
    if (!status) return;
    status.textContent = message;
    status.dataset.tone = tone || "";
  }

  function setBusy(busy) {
    if (!submit) return;
    // upload.js marks the form while a file is still in flight. Sending an
    // enquiry and uploading an attachment are separate states; the button must
    // stay disabled while either one is active.
    var uploadBusy = form.dataset.uploadBusy === "true";
    submit.disabled = busy || uploadBusy;
    submit.textContent = busy ? "Sending…" : defaultLabel;
    form.setAttribute("aria-busy", busy ? "true" : "false");
  }

  // The API answers with JSON on success and on the errors it knows about, and
  // with an HTML error page when it falls over. Tolerate all three.
  function readJson(response) {
    return response.text().then(function (text) {
      if (!text) return {};
      try {
        return JSON.parse(text);
      } catch (error) {
        return {};
      }
    });
  }

  form.addEventListener("submit", function (event) {
    if (!window.fetch || !window.FormData) return;
    // upload.js normally stops this in the capture phase; this guard keeps a
    // submit from slipping through if listener order or another script changes.
    if (form.dataset.uploadBusy === "true") {
      event.preventDefault();
      return;
    }

    /* A submit only reaches this handler when the browser considered the form
       valid, so the per-field marks from a previous attempt are stale now. */
    clearAll();
    event.preventDefault();
    setStatus("", "");
    setBusy(true);

    fetch(form.action, {
      method: "POST",
      body: new FormData(form),
      headers: { Accept: "application/json" },
    })
      .then(function (response) {
        return readJson(response).then(function (body) {
          return { ok: response.ok, status: response.status, body: body };
        });
      })
      .then(function (result) {
        if (result.ok && result.body.ok) {
          form.reset();
          setStatus("Thank you — your enquiry has been sent.", "success");
          // Only a confirmed server success counts as a lead. The helper is
          // absent when analytics is not configured, and accepts only the
          // fixed event + method pair; no form values leave this function.
          if (typeof window.ccdTrackEvent === "function") {
            window.ccdTrackEvent("generate_lead", { method: "inquiry_form" });
          }
          return;
        }

        if (result.body.error === "validation") {
          setStatus("Please check the fields marked as required and try again.", "error");
          return;
        }

        if (result.body.error === "rate_limited") {
          setStatus("Too many submissions from this connection. Please try again later.", "error");
          return;
        }

        if (result.body.error === "not_configured") {
          setStatus("The form is not available right now. Please email us instead.", "error");
          return;
        }

        if (result.status === 502 || result.status === 503 || result.status === 504) {
          setStatus("The server is taking too long to respond. Please try again in a moment.", "error");
          return;
        }

        setStatus("Something went wrong sending your enquiry. Please try again.", "error");
      })
      .catch(function () {
        setStatus("We could not reach the server. Please check your connection and try again.", "error");
      })
      .then(function () {
        setBusy(false);
      });
  });
})();
