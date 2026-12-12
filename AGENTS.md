# AGENTS.md

SnapLayer is a Chrome extension (Manifest V3) that overlays images and HTML mockups on any webpage. See README.md for features and usage; this file holds what you need to change the code safely.

## Setup and commands

Node and pnpm versions are pinned in `mise.toml`; run commands through them.

```bash
pnpm install
pnpm run dev       # vite build --watch into dist/ (reload the extension in chrome://extensions to pick up changes)
pnpm run build     # tsc --noEmit + production build into dist/
pnpm run lint      # biome check .
pnpm run format    # biome check --write (formatting, import order, Tailwind class order)
pnpm run test      # Vitest in watch mode; add `run` for a single pass
pnpm exec vitest run src/shortcuts.test.ts   # one test file
make test          # lint + test + build; the pre-commit hook (prek) runs this
```

Real-Chrome checks build their own copy of the extension and need a Chrome for Testing or Chromium binary in `CHROME_PATH`:

```bash
node scripts/check-html-security.mjs   # security boundaries of the HTML preview
node scripts/check-layer-behavior.mjs  # layer behavior that jsdom cannot show (focus, key delivery, hit testing)
```

## Architecture

- **Popup** (`index.html`, `src/App.tsx`, `src/components/ImageUploader.tsx`): reads a file or pasted content into a `LayerSource` and sends `ADD_IMAGE` / `ADD_HTML` (`src/types/messages.ts`) to the active tab. It injects `content.js` only when the first send fails.
- **Content script** (`src/content.ts`): renders each layer with React inside an open Shadow DOM (`#snapLayer-host`). CSS comes in through `?inline` so Tailwind never reaches the host page.
- **Layer** (`src/components/ImageOverlay.tsx`): one component for both kinds; `src/layer.ts` holds the per-kind defaults. State lives in `src/hooks/imageOverlayReducer.ts`; dragging and 8-direction resizing use pointer events in `src/hooks/useDragAndResize.ts`.
- **HTML layers** go through three frames: `HtmlPreview` iframe → `html-preview.html` (`src/html/preview.ts`, extension origin) → `public/html-sandbox.html` (manifest sandbox, opaque origin) → `srcdoc` frame with the user's HTML. The HTML travels by `chrome.runtime` messages, never through the host page.
- **Shortcuts** (`src/shortcuts.ts`): Alt+Shift+H / Alt+Shift+F, matched by `event.code`. A matched key from inside an HTML layer is relayed up the frames with `postMessage`.
- Vite builds two environments (`vite.config.ts`): `client` (popup, preview page) and `content` (content script). `@/` maps to `src/`.

## Rules that are easy to break

- **The host page is untrusted.** Keep the HTML preview's checks on message source, origin, `isTrusted`, and type at every hop, and keep the sandbox CSP in `public/manifest.json`. A change to any of these needs `check-html-security.mjs` to pass.
- **Without a layer, SnapLayer must not affect the page's keys.** The shortcut listener exists only while a layer is mounted; do not move it to `chrome.commands` or a permanent listener.
- Injecting `content.js` twice runs two content scripts (Delete then stops working). Inject once per tab.
- A frame hidden with `display: none` keeps focus in Chrome; return focus to the page when hiding a focused frame.

## Testing

- Vitest with jsdom and Testing Library; tests sit next to the source as `*.test.ts(x)`.
- `vitest.setup.ts` stubs the `chrome` API (`tabs`, `scripting`, `runtime`) and replaces `Image` with one that reports 400×300, because jsdom never loads data URLs.
- Use the Chrome checks for anything jsdom does not model: focus across frames, real key delivery, CSP, `isTrusted`, hit testing.

## Style

- Biome, not ESLint or Prettier. `pnpm run format` fixes formatting, import order, and Tailwind class order; do not hand-format.
- Conditional class names use `class-variance-authority` (`cva`).

## Commits and PRs

- Conventional Commits (`feat:`, `fix:`, `refactor:`, `test:`, `chore:`); release-please builds `CHANGELOG.md` and releases from them.
- CI (`.github/workflows/unit-test.yml`) runs lint, tests, build, and both Chrome check scripts on every PR to `main`.
