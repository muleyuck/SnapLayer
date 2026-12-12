# Changelog

## [0.6.0](https://github.com/muleyuck/SnapLayer/compare/snap-layer-v0.5.0...snap-layer-v0.6.0) (2026-12-12)


### Features

* add Alt+Shift layer shortcuts that work only while a layer exists ([#170](https://github.com/muleyuck/SnapLayer/issues/170)) ([dd5c050](https://github.com/muleyuck/SnapLayer/commit/dd5c05060b35ce2cbd8d0a59e7162c30bcaf6954))


### Bug Fixes

* keep overlay layer usable while the page shows a modal drawer ([#164](https://github.com/muleyuck/SnapLayer/issues/164)) ([8d33c30](https://github.com/muleyuck/SnapLayer/commit/8d33c3096e351dacf833bb96fb59fdfe65554579))
* keep typed width and height in toolbar inputs ([#166](https://github.com/muleyuck/SnapLayer/issues/166)) ([24ee0b8](https://github.com/muleyuck/SnapLayer/commit/24ee0b8dcc5b83cfc46173f63dff1c5aeaaf315f))

## [0.5.0](https://github.com/muleyuck/SnapLayer/compare/snap-layer-v0.4.1...snap-layer-v0.5.0) (2026-11-14)


### Features

* support HTML mockup overlays ([#134](https://github.com/muleyuck/SnapLayer/issues/134)) ([f85913a](https://github.com/muleyuck/SnapLayer/commit/f85913a5dcc19ca27b72764d274527eb30b8ba76))
* support pasting HTML source text ([#137](https://github.com/muleyuck/SnapLayer/issues/137)) ([6b1d761](https://github.com/muleyuck/SnapLayer/commit/6b1d761c6b0e9f1b42b391a33fff193afcf15dc8))


### Bug Fixes

* disclose HTML script execution and data transmission ([#138](https://github.com/muleyuck/SnapLayer/issues/138)) ([d9ad3c8](https://github.com/muleyuck/SnapLayer/commit/d9ad3c8f934dff8e789e906ac0bfbe4412541192))

## [0.4.1](https://github.com/muleyuck/SnapLayer/compare/snap-layer-v0.4.0...snap-layer-v0.4.1) (2026-07-08)


### Bug Fixes

* attach missing release asset by removing wxt.config.ts version update ([0532274](https://github.com/muleyuck/SnapLayer/commit/0532274fa82b4804311da9bf38affab177b98e5d))

## [0.4.0](https://github.com/muleyuck/SnapLayer/compare/snap-layer-v0.3.0...snap-layer-v0.4.0) (2026-07-08)


### Features

* add drag-time snap guides for image overlay ([#72](https://github.com/muleyuck/SnapLayer/issues/72)) ([cf3e917](https://github.com/muleyuck/SnapLayer/commit/cf3e917082688a81889ec632dd1bfe38779de339))
* add editable percentage input for image opacity control ([#70](https://github.com/muleyuck/SnapLayer/issues/70)) ([dac2d53](https://github.com/muleyuck/SnapLayer/commit/dac2d5379183e144a6e902454cb9946ce3f5ab73))

## [0.3.0](https://github.com/muleyuck/SnapLayer/compare/v0.2.0...v0.3.0) (2026-03-28)

This release contains only build system and tooling changes (WXT migration, Vite 8 upgrade) with no user-facing feature or bug fix changes.

## [0.2.0](https://github.com/muleyuck/SnapLayer/compare/v0.1.1...v0.2.0) (2026-03-15)

### Features

* add CollapseIcon and restore position/size after viewport fit ([#32](https://github.com/muleyuck/SnapLayer/issues/32)) ([164b620](https://github.com/muleyuck/SnapLayer/commit/164b620020e49558d0fa1fdb06e3755b6626b09f))
* add arrow key movement support for ImageOverlay ([#31](https://github.com/muleyuck/SnapLayer/issues/31)) ([8c0ce8e](https://github.com/muleyuck/SnapLayer/commit/8c0ce8e4f5e498c469ab8cead1d3c3676b56e773))
* add Backspace key support to delete ImageOverlay ([#30](https://github.com/muleyuck/SnapLayer/issues/30)) ([7901c69](https://github.com/muleyuck/SnapLayer/commit/7901c6953ac4e7bb86b2b2a1d71e154d11eb8686))
* add SettingsIconFilled to indicate toolbar expanded/collapsed state ([4f4b563](https://github.com/muleyuck/SnapLayer/commit/4f4b56392ef65842991ff73cda0eb541e0cd4a3a))

## [0.1.1](https://github.com/muleyuck/SnapLayer/compare/v0.1.0...v0.1.1) (2026-02-07)

### Features

* load content script on demand via sendMessage ([22a65bb](https://github.com/muleyuck/SnapLayer/commit/22a65bb))

### Bug Fixes

* restrict manifest permissions to minimum required ([070f979](https://github.com/muleyuck/SnapLayer/commit/070f979))

## [0.1.0](https://github.com/muleyuck/SnapLayer/releases/tag/v0.1.0) (2026-02-01)

### Features

* implement image overlay component with drag, resize, and opacity controls ([f7c0c4b](https://github.com/muleyuck/SnapLayer/commit/f7c0c4b))
* popup UI to upload image file ([42ed4b3](https://github.com/muleyuck/SnapLayer/commit/42ed4b3))
* add content script to send uploaded image to active tab ([638f0f4](https://github.com/muleyuck/SnapLayer/commit/638f0f4))
* add favicon and logo ([c26cadd](https://github.com/muleyuck/SnapLayer/commit/c26cadd))

### Bug Fixes

* vite resolve absolute path ([3933556](https://github.com/muleyuck/SnapLayer/commit/3933556))
* relative public base path ([424f05a](https://github.com/muleyuck/SnapLayer/commit/424f05a))
* import absolute path ([e6c9852](https://github.com/muleyuck/SnapLayer/commit/e6c9852))
* fix app title name ([35f13ad](https://github.com/muleyuck/SnapLayer/commit/35f13ad))
* add detailed error handling on ImageUploader ([46b6f26](https://github.com/muleyuck/SnapLayer/commit/46b6f26))
