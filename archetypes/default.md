---
# Fallback skeleton for content that is not a product record (pages, articles,
# case studies). Keep the provenance keys: the approval gate reads `draft`,
# `reviewStatus` and `createdBy` on every content file, and a page created
# without them is treated as `draft: false` by Hugo — which the gate then
# rejects. The gate's refusal is the intended outcome; a missing key must not
# become a silent publish.
title: "{{ replace .File.ContentBaseName "-" " " | title }}"
description: ""
date: {{ .Date }}
lastmod: {{ .Date }}
draft: true
reviewStatus: pending-review
productionReady: false
robots: noindex,nofollow
createdBy: human-editor
sourceChannel: cms
---

Draft. Replace with copy the owner has approved.
