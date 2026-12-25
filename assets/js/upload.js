/**
 * Enquiry form attachments.
 *
 * The server renders an honest no-JS state: one text field that takes a link.
 * This script asks /api/upload what it can actually accept and, only when the
 * endpoint reports a live bucket, replaces that field with a dropzone. That
 * order matters — a dropzone that appears and then fails on submit is worse than
 * no dropzone, and the binding is a deploy-time fact the static build cannot see.
 *
 * What each state says, and why
 * ----------------------------
 * - probing        nothing changes yet (the link field is already usable)
 * - disabled       a note under the field: links only, and why
 * - enabled        dropzone + file rows; the link field stays as a fallback
 * - uploading      rows show "Uploading…", submit is held
 * - error          the row explains itself; the rest of the form still works
 *
 * Accessibility notes, each of which was a real bug in an earlier draft
 * --------------------------------------------------------------------
 * 1. The dropzone is a <button>, not a div with role="button" — a div that wraps
 *    a real button is announced twice and cannot be activated by Enter.
 * 2. The native <input type="file"> is kept, but visually clipped rather than
 *    display:none, so a keyboard user reaching it with Tab still gets the OS
 *    picker (the same trap as the select control: a clipped native control keeps
 *    focus, a display:none one is both unfocusable and unreachable).
 * 3. Drag events are on the whole form area but drop is only handled from the
 *    zone: dropping onto the message textarea must not steal a paragraph.
 * 4. Every status change is announced in a role="status" region, and the row
 *    list is a plain <ul> so the count is read out.
 */
(function () {
  "use strict";

  var ENDPOINT = "/api/upload";
  var MAX_FILES = 3;
  var MAX_BYTES = 10 * 1024 * 1024;
  var ACCEPTED = ["pdf", "doc", "docx", "dwg", "dxf", "jpg", "jpeg", "png", "webp", "heic"];
  // Must match parseAttachments() in functions/api/inquiry.ts and
  // deploy/door-api/api.mjs. An id that fails this shape is dropped by the
  // server, so it must never be presented as an attached file in the UI.
  var ATTACHMENT_ID = /^inquiries\/\d{4}-\d{2}\/[A-Za-z0-9._-]+$/;

  /** Files already accepted by the server for this submission. The enquiry
   *  payload carries these ids; the bytes never leave the bucket. */
  var attached = [];

  function formatBytes(bytes) {
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
    if (bytes >= 1024) return Math.round(bytes / 1024) + " KB";
    return bytes + " B";
  }

  function extensionOf(name) {
    var dot = name.lastIndexOf(".");
    return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
  }

  /** Local pre-check so an obviously wrong file is rejected without a round
   *  trip. The endpoint re-checks everything; this is courtesy, not security. */
  function rejectReason(file) {
    if (ACCEPTED.indexOf(extensionOf(file.name)) === -1) {
      return "That file type is not accepted. Use PDF, DOC, DWG, JPG or PNG.";
    }
    if (file.size > MAX_BYTES) {
      return "That file is " + formatBytes(file.size) + ". The limit is 10 MB.";
    }
    if (file.size === 0) return "That file is empty.";
    return "";
  }

  function build(host, probe) {
    var form = host.closest("form");
    var linkInput = host.querySelector("input[type=text]");
    var labelText = host.querySelector(".json-form-label");
    // The authored label ("Upload File") travels on the wrapper, because the
    // rendered label intentionally says "Attachment link" until this script
    // proves uploads work. Reading the rendered text back would only ever
    // return that placeholder, so the dropzone would stay mislabelled.
    var authored = host.getAttribute("data-upload-label") || "";
    var caption = authored.trim() || "Attachments";

    // Everything this script adds lives in one wrapper, so removing it restores
    // the server-rendered state exactly.
    var ui = document.createElement("div");
    ui.className = "json-upload";

    var zone = document.createElement("button");
    zone.type = "button";
    zone.className = "json-upload-zone";
    var zoneTitle = document.createElement("span");
    zoneTitle.className = "json-upload-title";
    zoneTitle.textContent = "Drop files here, or choose from your device";
    var zoneHint = document.createElement("span");
    zoneHint.className = "json-upload-hint";
    zoneHint.textContent =
      "PDF, DOC, DWG or JPG · up to " + probe.maxFiles + " files · 10 MB each";
    zone.appendChild(zoneTitle);
    zone.appendChild(zoneHint);

    var picker = document.createElement("input");
    picker.type = "file";
    picker.multiple = true;
    picker.className = "json-upload-input";
    picker.setAttribute("accept", probe.accept.map(function (ext) { return "." + ext; }).join(","));
    picker.setAttribute("aria-hidden", "true");
    picker.tabIndex = -1;

    var list = document.createElement("ul");
    list.className = "json-upload-list";
    // Hidden inputs the existing submit path already knows how to send: form.js
    // posts `new FormData(form)`, so the ids travel with no change to it.
    var store = document.createElement("div");
    store.className = "json-upload-store";
    store.hidden = true;

    var status = document.createElement("p");
    status.className = "json-upload-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");

    ui.appendChild(zone);
    ui.appendChild(picker);
    ui.appendChild(list);
    ui.appendChild(status);
    ui.appendChild(store);

    // Reading order should match the affordance order: caption, dropzone, then
    // the weaker "or paste a link" path. The caption lives inside the <label>
    // only because Hugo renders it there, so lift it out first — the <label>
    // keeps working through its `for` attribute.
    var labelWrap = linkInput ? linkInput.closest("label") : null;
    if (labelText && labelWrap && labelWrap.contains(labelText)) {
      host.insertBefore(labelText, host.firstChild);
    }
    host.insertBefore(ui, labelText ? labelText.nextSibling : host.firstChild);

    // The link field stays. Plenty of suppliers have the drawing in Drive and a
    // link is one paste; removing it would force a download-then-upload. Its hint
    // goes outside the <label> so the sentence is not part of the click target.
    if (linkInput && labelWrap) {
      var fallback = document.createElement("p");
      fallback.className = "json-upload-fallback";
      fallback.textContent = "Or paste a link instead.";
      labelWrap.parentNode.insertBefore(fallback, labelWrap);
      linkInput.placeholder = "Paste a link (optional)";
    }
    if (labelText) labelText.textContent = caption;

    var pending = 0;
    // Bumped whenever the uploader is reset. Every async upload callback checks
    // its captured value so a response that arrives after a reset cannot
    // decrement the new pending count or re-attach an old file.
    var generation = 0;
    // Files turned away by the max-files limit have no row of their own, but
    // still belong in the summary so a partial selection is never reported as
    // an unqualified success.
    var overflowRejected = 0;

    function isValidAttachmentId(id) {
      return typeof id === "string" && ATTACHMENT_ID.test(id);
    }

    function readyAttachment(file) {
      return !!file && file.state === "done" && isValidAttachmentId(file.id);
    }

    function syncStore() {
      store.textContent = "";
      var emitted = 0;
      attached.forEach(function (file) {
        if (!readyAttachment(file)) return;
        var hidden = document.createElement("input");
        hidden.type = "hidden";
        hidden.name = "attachment_files";
        hidden.value = file.id + "|" + file.name;
        store.appendChild(hidden);
        emitted += 1;
      });
      store.hidden = emitted === 0;
      // form.js reads this before taking over a submit, and also respects it
      // when clearing its own sending state on the button.
      if (form) form.dataset.uploadBusy = pending > 0 ? "true" : "false";
    }

    function refreshStatus() {
      var counts = { uploading: 0, done: 0, failed: 0, rejected: overflowRejected };
      attached.forEach(function (file) {
        if (readyAttachment(file)) counts.done += 1;
        else if (file.state === "uploading") counts.uploading += 1;
        else if (file.state === "rejected") counts.rejected += 1;
        else counts.failed += 1;
      });

      var parts = [];
      if (counts.uploading > 0) {
        parts.push(counts.uploading + (counts.uploading === 1 ? " file uploading" : " files uploading"));
      }
      if (counts.done > 0) {
        parts.push(counts.done + (counts.done === 1 ? " file attached" : " files attached"));
      }
      if (counts.failed > 0) parts.push(counts.failed + " failed");
      if (counts.rejected > 0) parts.push(counts.rejected + " rejected");

      var text = parts.length ? parts.join(", ") + "." : "";
      if (overflowRejected > 0) {
        text += " Only " + probe.maxFiles + " files can be attached.";
      }
      status.textContent = text;
    }

    function syncSubmit() {
      if (pending > 0) {
        zone.setAttribute("aria-busy", "true");
      } else {
        zone.removeAttribute("aria-busy");
      }
      if (!form) return;
      var submit = form.querySelector("button[type=submit]");
      if (!submit) return;
      if (pending > 0) {
        submit.disabled = true;
        submit.setAttribute("aria-disabled", "true");
      } else {
        // form.js may still be sending the inquiry. Only re-enable the button
        // when that request is not in flight either.
        if (form.getAttribute("aria-busy") !== "true") submit.disabled = false;
        submit.removeAttribute("aria-disabled");
      }
    }

    function setBusy() {
      syncStore();
      syncSubmit();
    }

    function removeRow(index) {
      if (index < 0) return false;
      attached.splice(index, 1);
      render();
      setBusy();
      refreshStatus();
      return true;
    }

    function render() {
      while (list.firstChild) list.removeChild(list.firstChild);
      attached.forEach(function (file, index) {
        var row = document.createElement("li");
        row.className = "json-upload-row";
        if (file.state === "uploading") row.classList.add("is-busy");
        if (file.state === "error" || file.state === "rejected") row.classList.add("is-error");

        var name = document.createElement("span");
        name.className = "json-upload-name";
        name.textContent = file.name;

        var meta = document.createElement("span");
        meta.className = "json-upload-meta";
        if (file.state === "uploading") meta.textContent = "Uploading…";
        else if (file.state === "error" || file.state === "rejected") meta.textContent = file.error;
        else meta.textContent = formatBytes(file.size) + " · attached";

        row.appendChild(name);
        row.appendChild(meta);

        if (file.state !== "uploading") {
          var remove = document.createElement("button");
          remove.type = "button";
          remove.className = "json-upload-remove";
          remove.setAttribute("aria-label", "Remove " + file.name);
          remove.textContent = "×";
          remove.addEventListener("click", function () {
            if (!removeRow(attached.indexOf(file))) return;
            var summary = status.textContent;
            status.textContent = "Removed " + file.name + "." + (summary ? " " + summary : "");
          });
          row.appendChild(remove);
        }
        list.appendChild(row);
      });
    }

    function isRejectedError(code) {
      return code === "file_type" || code === "file_size" || code === "too_many_files";
    }

    function startUpload(entry, file, requestGeneration) {
      var body = new FormData();
      body.append("files", file, file.name);

      fetch(ENDPOINT, { method: "POST", body: body, headers: { Accept: "application/json" } })
        .then(function (response) {
          return response.json().then(function (json) {
            return { ok: response.ok, json: json || {} };
          });
        })
        .then(function (result) {
          if (requestGeneration !== generation) return;
          var first = result.json && result.json.files && result.json.files[0];
          if (result.ok && result.json.ok && first && isValidAttachmentId(first.id)) {
            entry.id = first.id;
            entry.name = first.name || entry.name;
            entry.state = "done";
          } else {
            var code = result.json && result.json.error;
            entry.state = isRejectedError(code) ? "rejected" : "error";
            entry.error = messageFor(code);
          }
        })
        .catch(function () {
          if (requestGeneration !== generation) return;
          entry.state = "error";
          entry.error = "Upload failed — check your connection.";
        })
        .then(function () {
          if (requestGeneration !== generation) return;
          pending = Math.max(0, pending - 1);
          render();
          setBusy();
          refreshStatus();
        });
    }

    function addFiles(fileList) {
      var files = Array.prototype.slice.call(fileList || []);
      if (!files.length) return;
      overflowRejected = 0;

      var room = probe.maxFiles - attached.length;
      if (files.length > room) {
        overflowRejected = files.length - Math.max(0, room);
        files = files.slice(0, Math.max(0, room));
        if (!files.length) {
          refreshStatus();
          return;
        }
      }

      var requestGeneration = generation;
      files.forEach(function (file) {
        var reason = rejectReason(file);
        if (reason) {
          attached.push({ name: file.name, size: file.size, state: "rejected", error: reason });
          return;
        }
        var entry = { name: file.name, size: file.size, state: "uploading" };
        attached.push(entry);
        pending += 1;
        startUpload(entry, file, requestGeneration);
      });

      render();
      setBusy();
      refreshStatus();
    }

    function resetUploader() {
      generation += 1;
      attached.length = 0;
      pending = 0;
      overflowRejected = 0;
      picker.value = "";
      render();
      setBusy();
      refreshStatus();
    }

    function messageFor(error) {
      if (error === "file_type") return "That file type is not accepted.";
      if (error === "file_size") return "That file is over 10 MB.";
      if (error === "too_many_files") return "Too many files.";
      if (error === "rate_limited") return "Too many uploads — try again shortly.";
      if (error === "uploads_disabled") return "Attachments are unavailable.";
      return "Upload failed — try again.";
    }

    zone.addEventListener("click", function () {
      picker.click();
    });

    picker.addEventListener("change", function () {
      addFiles(picker.files);
      // Reset so picking the same file twice fires change again.
      picker.value = "";
    });

    // Drag state is tracked on the zone only; the rest of the form is left
    // alone so a dragged paragraph is not silently intercepted.
    ["dragenter", "dragover"].forEach(function (type) {
      zone.addEventListener(type, function (event) {
        event.preventDefault();
        zone.classList.add("is-dragging");
      });
    });
    ["dragleave", "dragend"].forEach(function (type) {
      zone.addEventListener(type, function () {
        zone.classList.remove("is-dragging");
      });
    });
    zone.addEventListener("drop", function (event) {
      event.preventDefault();
      zone.classList.remove("is-dragging");
      var dt = event.dataTransfer;
      if (dt && dt.files && dt.files.length) addFiles(dt.files);
    });

    render();

    // Held submit: the browser will not let us cancel a FormData post cleanly
    // once it starts, so the button is marked and the submit is stopped while a
    // file is still in flight. Capture phase so this runs before form.js's own
    // listener on the form.
    if (form) {
      // Successful submission in form.js calls form.reset(); this clears the
      // uploader state as well as the server-rendered controls.
      form.addEventListener("reset", resetUploader);
      form.addEventListener(
        "submit",
        function (event) {
          if (pending > 0) {
            event.preventDefault();
            event.stopImmediatePropagation();
            status.textContent = "Please wait — your file is still uploading.";
            zone.focus();
          }
        },
        true
      );
    }
  }

  function unavailable(host) {
    var note = document.createElement("p");
    note.className = "json-upload-unavailable";
    note.textContent =
      "Attachments are not enabled on this site yet — paste a link to a shared file instead.";
    host.appendChild(note);
  }

  function start() {
    var hosts = document.querySelectorAll("[data-upload]");
    if (!hosts.length) return;
    if (!window.fetch || !window.FormData) return;

    fetch(ENDPOINT + "?probe=1", { headers: { Accept: "application/json" } })
      .then(function (response) {
        return response.ok ? response.json() : null;
      })
      .then(function (probe) {
        Array.prototype.forEach.call(hosts, function (host) {
          if (!probe || !probe.ok) return; // leave the link field alone
          if (!probe.uploads) {
            unavailable(host);
            return;
          }
          build(host, {
            maxFiles: probe.maxFiles || MAX_FILES,
            maxBytes: probe.maxBytes || MAX_BYTES,
            accept: probe.accept || ACCEPTED
          });
        });
      })
      .catch(function () {
        // A network failure leaves the link field, which still works.
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
