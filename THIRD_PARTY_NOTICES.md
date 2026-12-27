# Third-party notices

Cauldron's code is MIT (see `LICENSE`). This file records every third-party work
whose code, look or structure has been taken into this repository.

Where something was only _read_ — studied to understand how a problem is solved —
it is listed at the bottom as reference and carries no licence obligation. Naming a
studied project here is not a claim that any of its code is present.

## Code or look in this repository

### ThreeUI Community

- Copyright (c) 2026 Meng To
- Licence: MIT
- What was taken: the visual look of the five credited starter pieces under
  `catalogue/pieces/` (metadata in `catalogue/pieces/index.json`, embedded by
  `crates/cauldron-catalogue/src/pieces.rs`), rewritten as plain Astro.
- https://threeui.com

Everything else in the component library is Cauldron's own work, written as
portable Astro components for Cauldron.

### Starquix

- Copyright (c) 2026 Oleg Maykhopar and Nikita Osadchiy
- Licence: MIT
- What was taken for Your AI key: the provider wiring (OpenRouter, Anthropic,
  OpenAI, and Ollama through OpenAI-compatible chat-completions endpoints) and
  the status-based failure classifier, adapted in
  `crates/cauldron-agent/src/openrouter.rs` from `app/src/ai/AIService.ts` and
  `app/src/ai/failure.ts`; and the rule that a secret is refused when the OS
  keychain cannot store it, adapted in `crates/cauldron-agent/src/keys.rs` from
  `desktop/src/main.mjs`. Cauldron keeps the key in the Rust backend and OS
  keychain (`keyring`); Starquix's renderer-side storage of its AI settings was
  deliberately not taken.
- https://github.com/Mayhopar/Starquix (commit `5a6240e`)

## Images

### Design-direction photographs

- Files: `catalogue/assets/directions/*.webp` (one per direction, embedded by
  `crates/cauldron-catalogue`; each filename names the brief it was made from).
- Made on 22 Nov 2026 with Black Forest Labs' FLUX.2 [klein] 9B image model,
  through fal.ai. They are AI-generated, not stock or third-party photographs.

## Studied, not copied

Read in a private research folder, never a dependency, submodule or vendored
copy.

- **Starquix** — https://github.com/Mayhopar/Starquix, MIT, commit `5a6240e`
  (v0.0.2, 22 Nov 2026). Read for the canvas, SEO panel, bring-your-own-key
  handling and platform builds. Compare widths is our own implementation on
  native Tauri child webviews; the code taken for Your AI key is listed in the
  first section.
- **React Bits**, **OriginKit**, **Superdesign**, **Design Bites** — discovery
  leads for library ideas; credited in the library UI as sources of ideas, with
  no code taken.

If you add code from another project, add it to the first section of this file in
the same pull request, with its copyright line and licence.
