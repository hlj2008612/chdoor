#!/usr/bin/env node
/**
 * Publication approval gate.
 *
 * AGENTS.md: "AI-generated or imported content is draft content until a human
 * editor approves it."
 *
 * This rule used to live only in `layouts/partials/_markdown-list-items.html`,
 * where it decided whether a record appeared in a LIST. That is not the same
 * question as whether the page is published: `draft` and `publishDate` decide
 * that, and Hugo has no template hook that can suppress a page which passed
 * them. So a `draft: false` record written by the CMS was built, written to
 * `public/`, linked, sitemapped and indexable, while the list-filter silently
 * dropped only its card. Proof: a test record with `draft: false` /
 * `reviewStatus: pending-review` / `createdBy: sveltia-cms` produced a live
 * `public/products/<slug>/index.html`.
 *
 * The gate therefore runs BEFORE the build and fails it. A record may only be
 * published when it is explicitly approved, or when it is attributed to a human
 * editor (for those the author IS the approver). Everything else — CMS-written,
 * scaffolded, imported, or simply missing the field — must stay `draft: true`.
 *
 * Run: node scripts/check-content-approval.mjs   (wired into prebuild)
 * Exit code 1 on any violation, 0 when clean.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = process.cwd();
const CONTENT = join(ROOT, "content");

const rel = (p) => relative(ROOT, p).split(sep).join("/");

/** Section bundles (`_index.md`) are hand-authored scaffolding with no
 *  provenance fields; they carry no facts and are not subject to the gate. */
const isBundle = (file) => file.endsWith(`${sep}_index.md`);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (entry.endsWith(".md")) out.push(full);
  }
  return out;
}

/** Read a top-level scalar from the YAML front matter, tolerating quotes.
 *  Nested `ops:` keys are searched only as a fallback for `createdBy`, because
 *  the records carry provenance in both places and they must not disagree. */
function frontMatterValue(text, key) {
  const match = text.match(new RegExp(`^${key}:[ \\t]*(.*)$`, "m"));
  if (!match) return null;
  return match[1].trim().replace(/^["']|["']$/g, "");
}

function opsValue(text, key) {
  const block = text.match(/^ops:\s*$([\s\S]*?)(?=^\S|\Z)/m);
  if (!block) return null;
  const match = block[1].match(new RegExp(`^[ \\t]+${key}:[ \\t]*(.*)$`, "m"));
  if (!match) return null;
  return match[1].trim().replace(/^["']|["']$/g, "");
}

/** Category slugs are declared in data/product_categories.yaml. Checking them
 *  here rather than only inside product-category-slug.html matters because that
 *  partial runs while rendering a product CARD, and a draft record renders no
 *  card — so a typo in `productType` would go unnoticed until the day the record
 *  is approved, which is the worst possible moment to discover it. */
function legalCategories() {
  const text = readFileSync(join(ROOT, "data", "product_categories.yaml"), "utf8");
  const slugs = [];
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*-\s*slug:\s*(\S+)\s*$/);
    if (match) slugs.push(match[1].replace(/^["']|["']$/g, ""));
  }
  return slugs;
}

const problems = [];
const counts = { scanned: 0, published: 0, draft: 0 };
const CATEGORIES = legalCategories();

for (const file of walk(CONTENT)) {
  if (isBundle(file)) continue;
  const text = readFileSync(file, "utf8");
  if (!/^---\r?\n/.test(text)) continue;
  counts.scanned += 1;

  const draftRaw = frontMatterValue(text, "draft");
  // Hugo treats an absent `draft` as false, i.e. publish immediately.
  const isDraft = draftRaw === null ? false : draftRaw === "true";
  const reviewStatus = (frontMatterValue(text, "reviewStatus") || "").toLowerCase();
  const createdBy = (
    frontMatterValue(text, "createdBy") ||
    opsValue(text, "createdBy") ||
    ""
  ).toLowerCase();

  // A record may not belong to a category that the site does not know about:
  // the card would silently lose its filter target, or the product would drop
  // out of the navigation entirely with no error anywhere.
  const productType = (frontMatterValue(text, "productType") || "").toLowerCase();
  if (productType && !CATEGORIES.includes(productType)) {
    problems.push(
      `${rel(file)}: productType is "${productType}", which is not declared in ` +
        `data/product_categories.yaml (allowed: ${CATEGORIES.join(", ")})`
    );
  }

  if (isDraft) {
    counts.draft += 1;
    continue;
  }

  counts.published += 1;
  const approved = reviewStatus === "approved";
  const humanAuthored = createdBy === "human-editor";

  if (!approved && !humanAuthored) {
    problems.push(
      `${rel(file)}: publishes with draft:false but reviewStatus is ` +
        `"${reviewStatus || "missing"}" and createdBy is "${createdBy || "missing"}" — ` +
        `an unapproved, non-human-authored record may not be published`
    );
  }

  // Provenance in two places is a drift hazard: a record can look approved in
  // one and pending in the other, and each reader believes whichever it read.
  const opsCreatedBy = (opsValue(text, "createdBy") || "").toLowerCase();
  const topCreatedBy = (frontMatterValue(text, "createdBy") || "").toLowerCase();
  if (opsCreatedBy && topCreatedBy && opsCreatedBy !== topCreatedBy) {
    problems.push(
      `${rel(file)}: createdBy is "${topCreatedBy}" at the top level but "${opsCreatedBy}" under ops:`
    );
  }
}

if (problems.length > 0) {
  console.error(`\n${problems.length} approval violation(s):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error(
    "\nSet draft: true (or record reviewStatus: approved after a human editor has read it)."
  );
  process.exit(1);
}

console.log(
  `approval gate ok — ${counts.scanned} record(s) scanned, ${counts.published} approved for publication, ${counts.draft} draft(s)`
);
