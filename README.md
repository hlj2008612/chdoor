# Carbon Crystal Door — public frontend

Source for the public Hugo website of Carbon Crystal Door.

**GitHub Pages preview:** <https://hlj2008612.github.io/chdoor/>

This repository is a **frontend-only public mirror**. The local Admin V2 content backend, SQLite databases, deployment configuration, credentials and internal planning documents are intentionally not included here. The GitHub Pages build is static: live inquiry delivery, uploads and admin publishing require separate backend services and are not provided by this repository.

The site is still in pre-release: only approved content is built, and some catalogue items remain drafts pending real product material.

## Build locally

Requires Node.js and Git. The pinned Hugo Extended 0.163.3 binary is downloaded and checksum-verified automatically by the build wrapper.

```sh
npm run dev      # local Hugo preview
npm run build    # production build to ./public
```

`npm run build` runs the content publish-state and approval checks first. Do not add unapproved or placeholder content to public pages.

## Layout

- `content/` — approved public Markdown content
- `layouts/` — Hugo templates
- `assets/` — source CSS, JavaScript, images
- `data/` — public navigation and site data
- `static/` — favicon and self-hosted fonts
- `scripts/` — frontend build wrapper and publish checks

## Publishing

The `gh-pages` branch holds the compiled static output for GitHub Pages. Publish by building with base URL `https://hlj2008612.github.io/chdoor/` and updating that branch.

No credentials or private data belong in this repository. See [LICENSE](LICENSE).
