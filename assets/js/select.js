/**
 * Custom dropdown for the inquiry form's <select> controls.
 *
 * WHY THIS EXISTS
 * An <option> is one of the few elements the browser will barely style: the
 * popup list is painted by the operating system, so the hover row is the system
 * highlight (a hard blue on Windows) and the font is the system UI face. That is
 * what the inquiry form's Country and Inquiry Type fields looked like. CSS
 * cannot reach into that popup — the only way to design it is to draw the list
 * yourself.
 *
 * THE CONTRACT
 * The real <select> stays in the document and stays the single source of
 * truth: it keeps its id (so <label for> still works), its name (so FormData
 * still carries the field), its required flag and its options. This script only
 * mirrors it:
 *
 *   select  --change-->  button label + listbox aria-selected
 *   listbox --click--->  select.value + a dispatched `change` event
 *
 * Nothing here keeps its own copy of the state, so form.reset(), a browser
 * restore and a validation failure all land in the same place.
 *
 * WHY THE SELECT IS CLIPPED, NOT display:none
 * A hidden-by-display required control makes Chrome refuse the submission
 * outright with "An invalid form control with name='' is not focusable" — the
 * form silently does nothing. Clipping it keeps it focusable and validatable;
 * we handle the empty case ourselves with a readable message instead.
 *
 * WHY THE BUTTON IS role="combobox" AND NOT A <select>
 * That is the ARIA pattern the keyboard interaction below implements, and it is
 * the one screen readers announce as a dropdown with an expanded list.
 */
(() => {
  "use strict";

  const selects = Array.from(document.querySelectorAll(".json-form select"));
  if (selects.length === 0) return;

  let uid = 0;
  // Only one panel may be open at a time; Escape and outside clicks both need
  // to find "the one that is open".
  let openState = null;

  const chevron =
    '<svg class="json-select-chevron" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 6.5 8 10.5 12 6.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const check =
    '<svg class="json-select-check" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /** The text a closed control should read: the option's label, not its value. */
  const labelOf = (select) =>
    select.selectedIndex >= 0 && select.options[select.selectedIndex]
      ? select.options[select.selectedIndex].textContent.trim()
      : "";

  /**
   * The field's own name, taken from the label that points at it.
   *
   * `.json-form-label` holds the visible caption and the select sits BESIDE it
   * inside the same <label>, so `label.textContent` returns "Country / Region *
   * Select… United States Canada …" — every option, concatenated. Reading the
   * caption span first and only falling back to a trimmed textContent keeps the
   * error message to the field name.
   */
  const fieldLabelOf = (select) => {
    if (!select.id) return "";
    const labelEl = document.querySelector(`label[for="${select.id}"]`);
    if (!labelEl) return "";
    const caption = labelEl.querySelector(".json-form-label");
    const raw = caption ? caption.textContent : labelEl.firstChild?.textContent || "";
    return raw.replace(/\*+\s*$/, "").trim();
  };

  const isPlaceholder = (select) => select.selectedIndex <= 0 && select.options[0] && select.options[0].value === "";

  const close = (state, { focusButton = false, returnFocus = true } = {}) => {
    if (!state) return;
    state.panel.hidden = true;
    state.button.setAttribute("aria-expanded", "false");
    // A dangling aria-activedescendant on a collapsed combobox makes screen
    // readers announce an option that is no longer on screen.
    state.button.removeAttribute("aria-activedescendant");
    state.root.dataset.open = "false";
    if (openState === state) openState = null;
    if (focusButton || returnFocus) state.button.focus({ preventScroll: true });
  };

  const open = (state, activeIndex) => {
    if (openState && openState !== state) close(openState, { returnFocus: false });
    openState = state;
    state.panel.hidden = false;
    state.root.dataset.open = "true";
    state.button.setAttribute("aria-expanded", "true");
    // Opening on the current choice is what a native select does, and it means
    // ArrowUp/ArrowDown start moving from where the visitor already is.
    setActive(state, typeof activeIndex === "number" ? activeIndex : Math.max(state.select.selectedIndex, 0));
  };

  const setActive = (state, index) => {
    const options = state.options;
    if (options.length === 0) return;
    const next = Math.min(Math.max(index, 0), options.length - 1);
    state.activeIndex = next;
    for (let i = 0; i < options.length; i += 1) {
      const isActive = i === next;
      options[i].classList.toggle("is-active", isActive);
      options[i].setAttribute("aria-selected", String(isActive));
      if (isActive) {
        state.button.setAttribute("aria-activedescendant", options[i].id);
        // `nearest` keeps a long list's scroll position steady while moving
        // through the middle of it.
        options[i].scrollIntoView({ block: "nearest" });
      }
    }
  };

  const choose = (state, index) => {
    const select = state.select;
    if (index < 0 || index >= select.options.length) return;
    const changed = select.selectedIndex !== index;
    select.selectedIndex = index;
    sync(state);
    if (changed) {
      // A form that listens for `change` (or a future analytics hook) must see
      // this exactly as it would see a native pick.
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    close(state);
  };

  /** Push the select's current value onto the button and the listbox. */
  const sync = (state) => {
    const text = labelOf(state.select);
    state.label.textContent = text;
    state.root.dataset.empty = isPlaceholder(state.select) ? "true" : "false";
    for (const option of state.options) {
      const selected = Number(option.dataset.index) === state.select.selectedIndex;
      option.dataset.selected = selected ? "true" : "false";
      option.querySelector(".json-select-check").style.visibility = selected ? "visible" : "hidden";
    }
  };

  const enhance = (select) => {
    if (select.dataset.enhanced === "true") return;
    select.dataset.enhanced = "true";

    const root = document.createElement("div");
    root.className = "json-select";
    root.dataset.open = "false";
    if (select.required) root.dataset.required = "true";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "json-select-trigger";
    button.setAttribute("role", "combobox");
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-expanded", "false");
    if (select.required) button.setAttribute("aria-required", "true");
    if (select.id) button.id = `${select.id}-trigger`;
    // The label points at the select, so give the trigger its own name.
    const fieldLabel = fieldLabelOf(select);
    if (fieldLabel) button.setAttribute("aria-label", fieldLabel);

    const label = document.createElement("span");
    label.className = "json-select-label";
    button.append(label);
    button.insertAdjacentHTML("beforeend", chevron);

    const panel = document.createElement("div");
    panel.className = "json-select-panel";
    panel.hidden = true;
    panel.id = `json-select-panel-${(uid += 1)}`;
    panel.setAttribute("role", "listbox");
    if (fieldLabel) panel.setAttribute("aria-label", fieldLabel);
    button.setAttribute("aria-controls", panel.id);

    const options = [];
    for (let i = 0; i < select.options.length; i += 1) {
      const source = select.options[i];
      const option = document.createElement("div");
      option.className = "json-select-option";
      option.id = `${panel.id}-opt-${i}`;
      option.dataset.index = String(i);
      option.setAttribute("role", "option");
      // The empty option is the "Select…" placeholder: it is a legal choice in
      // markup, but offering it back in an open list reads as an unfinished
      // control, so it is shown muted and marked as the empty state.
      if (source.value === "") option.dataset.placeholder = "true";

      const text = document.createElement("span");
      text.className = "json-select-option-text";
      text.textContent = source.textContent.trim();
      option.append(text);
      option.insertAdjacentHTML("beforeend", check);

      option.addEventListener("click", (event) => {
        event.preventDefault();
        choose(state, i);
      });
      // Mouse hover and keyboard movement must not fight: hover moves the
      // highlight, and the next ArrowDown continues from there.
      option.addEventListener("mousemove", () => {
        if (openState === state && state.activeIndex !== i) setActive(state, i);
      });

      panel.append(option);
      options.push(option);
    }

    const state = { root, button, label, panel, options, select, activeIndex: -1 };

    // Hide the native control geometrically rather than with display:none.
    select.classList.add("json-select-native");
    select.setAttribute("tabindex", "-1");
    select.setAttribute("aria-hidden", "true");
    // `required` moves to the trigger. Left on the real control it hands the
    // submission to the browser's constraint validation, which aborts BEFORE
    // the submit event — so our readable message never runs, the button appears
    // to do nothing, and the bubble is anchored to a 1px clipped box nobody can
    // see. The requirement itself is unchanged: it is enforced in the submit
    // handler below, and announced through aria-required.
    if (select.required) {
      state.required = true;
      select.required = false;
    }

    select.parentNode.insertBefore(root, select);
    root.append(button, panel, select);

    // The template marks selects data-float="off" so a no-script visitor keeps
    // the stacked caption (a native <select> draws its own option text inside
    // the box, which would collide with an in-box caption). Now that the
    // trigger renders that text instead, the field can adopt the same in-box
    // floating caption as every text input — which is what makes the row line
    // up with its neighbours.
    const field = select.closest(".json-form-field");
    if (field) field.removeAttribute("data-float");

    button.addEventListener("click", () => {
      if (openState === state) close(state);
      else open(state);
    });

    button.addEventListener("keydown", (event) => {
      const key = event.key;
      const isOpen = openState === state;
      if (key === "ArrowDown" || key === "ArrowUp") {
        event.preventDefault();
        if (!isOpen) {
          open(state);
          return;
        }
        // Skip the placeholder when moving by keyboard from it.
        const step = key === "ArrowDown" ? 1 : -1;
        let next = state.activeIndex + step;
        if (next < 0) next = 0;
        if (next > options.length - 1) next = options.length - 1;
        setActive(state, next);
        return;
      }
      if (key === "Home" || key === "End") {
        if (!isOpen) return;
        event.preventDefault();
        setActive(state, key === "Home" ? 0 : options.length - 1);
        return;
      }
      if (key === "Enter" || key === " " || key === "Spacebar") {
        event.preventDefault();
        if (!isOpen) open(state);
        else choose(state, state.activeIndex);
        return;
      }
      if (key === "Escape") {
        if (!isOpen) return;
        event.preventDefault();
        event.stopPropagation();
        close(state);
        return;
      }
      if (key === "Tab") {
        if (isOpen) close(state, { returnFocus: false });
        return;
      }
      // Type-ahead, the one native affordance people actually use on a long
      // list: typing "S" jumps to the first option starting with S.
      if (key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const typed = key.toLowerCase();
        const from = isOpen ? state.activeIndex + 1 : 0;
        const ordered = options.slice(from).concat(options.slice(0, from));
        const hit = ordered.find((option) => {
          const text = option.textContent.trim().toLowerCase();
          return text.startsWith(typed);
        });
        if (hit) {
          event.preventDefault();
          if (!isOpen) open(state, Number(hit.dataset.index));
          else setActive(state, Number(hit.dataset.index));
        }
      }
    });

    select.addEventListener("change", () => sync(state));
    // form.reset() fires `reset` before it restores the defaults, so the mirror
    // has to wait a frame or it reads the pre-reset value.
    select.form?.addEventListener("reset", () => {
      window.requestAnimationFrame(() => sync(state));
    });

    sync(state);
  };

  for (const select of selects) enhance(select);

  /* ---- Required-field gate ------------------------------------------------
     `required` was moved off the real control (see enhance()), because a
     clipped required control makes the browser abort the submission before any
     submit handler runs — the click would look like nothing happened. The
     requirement is enforced here instead, in the CAPTURE phase so it lands
     before form.js's fetch handler and can stop it. It fires only for an
     enhanced, required, still-empty select; every other submit is untouched.

     The message goes into the field's own [data-field-error] slot, the same one
     form.js writes for native failures, so a form with one empty text field and
     one empty select shows two messages in the same place in the same style
     rather than one inline and one in a banner at the bottom. */
  const forms = new Set(selects.map((select) => select.form).filter(Boolean));
  for (const form of forms) {
    form.addEventListener(
      "submit",
      (event) => {
        for (const select of form.querySelectorAll(".json-form select[data-enhanced='true']")) {
          const root = select.closest(".json-select");
          if (!root || root.dataset.required !== "true") continue;
          if (select.value !== "") continue;
          event.preventDefault();
          event.stopImmediatePropagation();
          root.dataset.invalid = "true";
          const label = fieldLabelOf(select);
          const message = label ? `Please choose ${label} before sending.` : "Please choose an option before sending.";
          const field = root.closest(".json-form-field");
          const slot = field?.querySelector("[data-field-error]");
          if (slot) slot.textContent = message;
          if (field) {
            // Same restart trick as form.js: the shake has to play again on a
            // second submit, and re-setting an unchanged attribute does not
            // replay an animation.
            field.removeAttribute("data-invalid");
            void field.offsetWidth;
            field.setAttribute("data-invalid", "true");
          }
          const button = root.querySelector(".json-select-trigger");
          if (slot?.id) button?.setAttribute("aria-describedby", slot.id);
          button?.focus({ preventScroll: true });
          button?.setAttribute("aria-invalid", "true");
          return;
        }
      },
      true
    );
  }

  // Choosing anything clears the invalid mark, so the error does not outlive
  // the problem. The message goes with it: leaving "Please choose Country"
  // under a filled-in control reads as a second, unrelated error.
  document.addEventListener("change", (event) => {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    const root = select.closest(".json-select");
    if (!root) return;
    if (root.dataset.invalid === "true") {
      delete root.dataset.invalid;
      const button = root.querySelector(".json-select-trigger");
      button?.removeAttribute("aria-invalid");
      button?.removeAttribute("aria-describedby");
    }
    const field = root.closest(".json-form-field");
    if (!field || field.getAttribute("data-invalid") !== "true") return;
    field.removeAttribute("data-invalid");
    const slot = field.querySelector("[data-field-error]");
    if (slot) slot.textContent = "";
    const form = select.form;
    const status = form?.querySelector("[data-form-status]");
    if (status && status.dataset.tone === "error") {
      status.textContent = "";
      status.dataset.tone = "";
    }
  });

  document.addEventListener("click", (event) => {
    if (!openState) return;
    if (openState.root.contains(event.target)) return;
    close(openState);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && openState) {
      event.preventDefault();
      close(openState);
    }
  });
})();
