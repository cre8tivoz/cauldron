<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/logo-dark.svg">
    <img src=".github/readme/logo-light.svg" alt="Cauldron" width="232">
  </picture>
</p>

<p align="center">Free visual builder for Astro websites, with design taste built in. Mac app.</p>

<p align="center">
  <a href="https://github.com/cre8tivoz/cauldron/releases/latest"><img src=".github/readme/btn-download.svg" alt="Download for Mac" height="36"></a>
  <a href="https://github.com/cre8tivoz/cauldron/releases"><img src=".github/readme/btn-releases.svg" alt="Releases" height="36"></a>
</p>

<p align="center">
  <a href="LICENSE"><img src=".github/readme/badge-licence.svg" alt="MIT licence" height="22"></a>
  <img src=".github/readme/badge-platform.svg" alt="macOS, Apple Silicon" height="22">
  <a href="https://astro.build"><img src=".github/readme/badge-stack.svg" alt="Astro" height="22"></a>
</p>

<p align="center">
  <img src=".github/readme/cauldron-hero.jpg" alt="Cauldron workspace showing the Agent panel with starter prompts, live Sunday Table Astro preview with canvas selection controls, and the visual Inspector" width="900">
</p>

Cauldron opens or creates an [Astro](https://astro.build) site folder on your Mac and shows the real site live alongside an AI agent and visual inspector. Edit by hand or ask your agent to build; everything is saved as ordinary Astro files in your own folder, with no lock-in.

## Build with agents

Drive **Antigravity**, **Codex**, **Hermes**, or **Claude Code** directly from the built-in Agent panel using the tools already installed on your Mac. Agents receive your site's active design direction and tokens, work through Cauldron's checked actions, and every run comes with live progress and per-run undo.

No agent installed? Choose **Your AI key** in the Agent panel and paste a key from **OpenRouter**, **Anthropic** or **OpenAI**, or point it at a model running locally in **Ollama**. The chat then runs inside Cauldron with the same checked actions and undo. Your key is encrypted by your Mac's keychain and is only ever sent to the provider you chose.

## Design taste built in

Pick from **10 curated design directions** (including Long Lunch, Clear Ground, Solid Ground, Silver Screen, Componine, Niki Studio, and Henry From Online) or measure a reference URL to generate tokens for colour, typography, spacing, and radii. Preview your site at **Desktop**, **Tablet (768px)**, and **Phone (375px)** widths — one at a time, or all three side by side with **Compare widths**, each rendered at its real width so the layout reacts exactly as it will on a phone.

<p align="center">
  <img src=".github/readme/cauldron-design.jpg" alt="Design directions screen showing ten miniature page previews, curated palettes, typography pairings, and reference URL matcher" width="840">
</p>

## Publish or export

Commit and push through the site's own Git repository, deploy in one click to **Cloudflare Pages**, **Vercel**, or **GitHub Pages**, or export a pure static `dist/` build.

<p align="center">
  <img src=".github/readme/cauldron-publish.jpg" alt="Publishing panel with Git publishing, static build export, and one-click Cloudflare Pages, Vercel, and GitHub Pages deploy" width="840">
</p>

## Also included

<table>
  <tr>
    <td width="50%"><img src=".github/readme/cauldron-projects.jpg" alt="Projects home screen showing site cards with live preview snapshots"><br><b>Projects &amp; starters.</b> Five ready-to-go Astro starters and project cards with live snapshots.</td>
    <td width="50%"><img src=".github/readme/cauldron-library.jpg" alt="Section library showing plain-Astro tokenised components and search"><br><b>Section library.</b> A plain-Astro, tokenised library across seven categories, with live previews and search.</td>
  </tr>
  <tr>
    <td><img src=".github/readme/cauldron-quality.jpg" alt="Quality checks report measuring load speed, tokens, headings, and responsive layout"><br><b>Quality &amp; accessibility.</b> Real build checks across 375px, 768px, and 1280px widths, with agent follow-up.</td>
    <td><img src=".github/readme/cauldron-seo.jpg" alt="SEO panel showing page audit sidebar, title and description fields, and live Google Search and social share previews"><br><b>SEO in your own files.</b> Edit page titles, descriptions, share images, and noindex directly in your Astro and Markdown files with live search and social previews.</td>
  </tr>
</table>

## Download (unsigned Mac build)

Download the latest macOS release from [GitHub Releases](https://github.com/cre8tivoz/cauldron/releases), or build it locally from source (`Node.js` `>=22.23.4` with `26.13.0` in `.nvmrc`, `npm` `>=12.2.2`, and a current stable Rust toolchain with `cargo-tauri`):

```bash
npm install
npm run package   # produces target/release/bundle/macos/Cauldron.app
```

> **Unsigned macOS app — first launch:**
> Cauldron is distributed **unsigned and not notarised** (no Apple Developer certificate). On first launch, macOS Gatekeeper may block `Cauldron.app`:
>
> 1. Unzip `Cauldron-darwin-arm64-0.154.0.zip` and move **`Cauldron.app`** into **Applications**.
> 2. Try opening **`Cauldron.app`**. If macOS says the developer cannot be verified, dismiss the dialog.
> 3. Open **System Settings → Privacy & Security**, scroll down to the Cauldron notice, click **Open Anyway**, and confirm **Open**.

## Development

Requires **Node.js `>=22.23.4`** (`26.13.0` pinned in `.nvmrc`), **npm `>=12.2.2`**, and a current stable **Rust** toolchain (`rustc` / `cargo`, with `tauri-cli` for `cargo tauri dev` and `cargo tauri build`). `pnpm` is optional and used automatically for shared site dependencies when installed.

```bash
git clone https://github.com/cre8tivoz/cauldron.git
cd cauldron
npm install
npm start
```

Checks:

```bash
npm run check       # type check, lint, formatting, Clippy, and Rust unit tests
npm run smoke       # build the Tauri app, open it hidden, confirm it starts
npm run verify:mac  # run check + local Mac smoke verification
```

| Folder            | Contents                                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------- |
| `crates/`         | Rust engine crates: catalogue, core site/project ops, Astro/CSS editor, MCP server, agents, and quality       |
| `src-tauri/`      | Tauri v2 desktop shell, native preview webviews, commands, and macOS bundle configuration                     |
| `catalogue/`      | Design directions, Astro starter templates, and library pieces as real files                                  |
| `src/components/` | React editor interface (Agent panel, Inspector, Projects, Library, Design, Content, SEO, Quality, Publishing) |
| `scripts/`        | Tauri smoke test runner and local Git hook installer                                                          |
| `docs/`           | Architecture, product, and contributor notes                                                                  |

Want to tinker or send a pull request? See [CONTRIBUTING.md](CONTRIBUTING.md).

## Documentation

[`docs/`](docs/README.md) is the written record: how the app is built, what it stores on disk, what the agent is allowed to do, the quality bar, and how to test and release it. Start with [the index](docs/README.md) or jump straight to [the architecture overview](docs/architecture/overview.md).

## Contributing

Cauldron wants help, and not only from developers. The place where a contribution lands deepest is the **component library** — the built-in sections and effects you drop into a site.

- **If you don't write code:** a reference URL and a screenshot is a real contribution. Use the **Component suggestion** issue form.
- **If you write CSS or HTML:** each piece is plain Astro with its own styles, and [CONTRIBUTING.md](CONTRIBUTING.md) sets out the four rules it has to meet.
- **If you write code:** clone it, run `npm run check`, send a small pull request.

Issues live in [GitHub Issues](https://github.com/cre8tivoz/cauldron/issues) — no ticket or invite needed. Behaviour expectations are in [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and security reports go through [SECURITY.md](SECURITY.md), never a public issue.

## Privacy

Your sites, recents list, run history, and preview thumbnails stay on your Mac. Cauldron has **no telemetry, no analytics, and no tracking**.

The app only goes online when you ask it to:

- load Google Fonts in site previews or the Design directions view;
- download npm/pnpm packages when you create or prepare an Astro project;
- send your requests to the AI provider you chose, with your own key, when you use **Your AI key**;
- run your installed CLI agents (`agy`, `codex`, `hermes`, `claude`) or deploy to a host you choose (Git, Cloudflare Pages, Vercel, or GitHub Pages) using your own local credentials.

## Licence

MIT. See [LICENSE](LICENSE).
