---
# Product record skeleton.
#
# `hugo new products/<slug>.md` writes this. Every key below is read by a
# template or by scripts/check-content-approval.mjs; a key that is not read is
# not here, because a 28-key file where 12 keys do nothing teaches editors that
# the front matter is decorative.
#
# `draft: true` is not a default to be flipped casually. The approval gate
# refuses a build in which any record has `draft: false` without either
# `reviewStatus: approved` or `createdBy: human-editor`, which is the AGENTS.md
# rule enforced in code rather than in review.
title: "{{ replace .File.ContentBaseName "-" " " | title }}"
# One slug from data/product_categories.yaml. The checker rejects any other
# value, so a typo fails at build time instead of silently filing the product
# under no category.
productType: ""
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

**Draft product record.** Replace this paragraph with copy the brand owner has
verified. Until then the page stays `draft: true` and no build publishes it.

## Status

- owner:
- verified: NO
- source approval: pending

## What is missing

- Hero image
- Specifications
- Certifications (if any)
- Application references (if any)
- Lead time and warranty
