<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/logo-dark.svg">
    <img src=".github/readme/logo-light.svg" alt="Cauldron" width="232">
  </picture>
</p>

<p align="center">A free, friendly Mac app for designing and building real Astro websites — with good design taste built in.</p>

<p align="center">
  <a href="https://github.com/cre8tivoz/cauldron/releases/latest"><img src=".github/readme/btn-download.svg" alt="Download for Mac" height="36"></a>
  <a href="https://github.com/cre8tivoz/cauldron/releases"><img src=".github/readme/btn-releases.svg" alt="Releases" height="36"></a>
</p>

<p align="center">
  <img src=".github/readme/badge-rust.svg" alt="Built in Rust, 10 MB download" height="22">
  <img src=".github/readme/badge-platform.svg" alt="macOS, Apple Silicon" height="22">
  <a href="https://astro.build"><img src=".github/readme/badge-stack.svg" alt="Astro" height="22"></a>
  <a href="LICENSE"><img src=".github/readme/badge-licence.svg" alt="MIT licence" height="22"></a>
</p>

<p align="center">
  <img src=".github/readme/cauldron-walkthrough.gif" alt="Short walkthrough of Cauldron showing starter templates, design directions, the 33-piece component library, live editing, and Compare widths" width="900">
</p>

Open a website folder on your Mac — or start fresh from a starter template — pick a look, drop in ready-made components, edit right on the page, or ask your AI agent to help. Every page stays ordinary [Astro](https://astro.build) files in your own folder, with no accounts, no subscriptions, and no lock-in.

## Now rebuilt in Rust

Cauldron has been rebuilt from the ground up in Rust. A creative Mac app should feel light, quick, and quiet — never like an extra web browser humming away in the background.

- **~12× smaller download:** the Mac download shrank from **123 MB down to ~10 MB** (about **33 MB** once installed).
- **Opens in a blink:** ready in about a second and goes much easier on memory and battery, using macOS's own built-in web view instead of packing a separate browser.
- **Same plain Astro files:** everything still lives in your own folder and builds cleanly with or without Cauldron.

## Start with a template, make it yours

Kick off a new site with one of **5 starter templates** — **Penta**, **Sunday Table**, **Good Trade**, **The Desk**, or start clean with **Blank Astro Site**. The four themed starters are ready-to-edit multi-page Astro sites with smooth motion and thoughtful layouts, ready for your own words and images.

Pair any starter with **10 design directions** (`Long Lunch`, `Clear Ground`, `Solid Ground`, `Silver Screen`, `The Edit`, `After Hours`, `Open House`, `Componine`, `Niki Studio`, and `Henry From Online`) that pick your colours, fonts, and spacing together so every page feels cohesive.

<p align="center">
  <img src=".github/readme/cauldron-design.jpg" alt="Design directions screen showing ten curated visual looks with colour palettes, font pairings, and miniature page previews" width="840">
</p>

## Drop in ready-made components

Browse the **Component library** for **33 ready-to-use components** across 7 categories: Sections, Cards, Navigation, Buttons, Galleries, Text effects, and Backgrounds.

Preview every piece live in your own site's palette before adding it. When you click **Add to page**, Cauldron copies a plain, editable `.astro` file straight into your site folder — completely yours to tweak or keep forever.

<p align="center">
  <img src=".github/readme/cauldron-library.jpg" alt="Component library showing featured interactive components from the 33-piece Astro library alongside a live interactive Pricing Ticket preview" width="840">
</p>

## Work by hand, or alongside an AI agent

Drive **Antigravity**, **Codex**, **Hermes**, or **Claude Code** right from the built-in Agent panel using the tools already installed on your Mac. Every **Agent run** follows your site's **Design direction** and built-in **Taste rules**, shows live progress, and comes with one-click undo.

Don't have an agent installed? Choose **Your AI key** and connect **OpenRouter**, **Anthropic**, **OpenAI**, or a local **Ollama** model. Your key stays safely locked in your Mac's Keychain and is only sent to the provider you chose.

Preview your site at Desktop, Tablet (`768px`), and Phone (`375px`) widths — one at a time, or all three side by side with **Compare widths** so you can spot layout issues straight away.

<p align="center">
  <img src=".github/readme/cauldron-hero.jpg" alt="Cauldron workspace showing Antigravity in the Agent panel, live Sunday Table preview with a heading selected, and the visual Inspector on the right" width="840">
</p>

## Everything else you need to ship

<table>
  <tr>
    <td width="50%"><img src=".github/readme/cauldron-projects.jpg" alt="Projects home screen with the New project dialog showing the five starter templates and ten design directions"><br><b>Projects &amp; starter templates.</b> Switch between your sites with their saved colour palettes at a glance, or spin up a fresh starter in seconds.</td>
    <td width="50%"><img src=".github/readme/cauldron-quality.jpg" alt="Quality checks report showing a real site build, HTML and SEO checks, taste checks, and an honest note about browser checks not yet run"><br><b>Honest quality checks.</b> Runs a real build of your site and checks page weight, HTML structure, SEO tags, and design tokens — and tells you plainly what still needs a look in a browser.</td>
  </tr>
  <tr>
    <td><img src=".github/readme/cauldron-seo.jpg" alt="SEO panel showing page audit sidebar, title and description fields, and live Google Search and social share card previews"><br><b>SEO in your own files.</b> Edit page titles, descriptions, social share images, and search visibility right in your site's files, with live Google and social card previews.</td>
    <td><img src=".github/readme/cauldron-publish.jpg" alt="Publishing panel with Git publishing, static folder export, and one-click Cloudflare Pages, Vercel, and GitHub Pages deploy"><br><b>Quiet, one-click publishing.</b> Commit and push with Git, export a static folder, or publish straight to Cloudflare Pages, Vercel, or GitHub Pages when you're ready.</td>
  </tr>
</table>

## Download for Mac

Grab the latest build for Apple Silicon Macs from [GitHub Releases](https://github.com/cre8tivoz/cauldron/releases/latest) (`Cauldron-darwin-arm64-0.154.0.zip`, ~10 MB).

> **First launch (unsigned Mac app):**
> Cauldron is free and open source, and we don't pay for an Apple Developer certificate yet, so macOS asks for your okay the very first time you open it:
>
> 1. Unzip `Cauldron-darwin-arm64-0.154.0.zip` and drag **`Cauldron.app`** into **Applications**.
> 2. Try opening **`Cauldron.app`**. When macOS says it can't verify the developer, close that message.
> 3. Open **System Settings → Privacy & Security**, scroll down to the Cauldron note, click **Open Anyway**, and confirm **Open**.

## Help out or dig deeper

Cauldron is built in the open, and you don't need to be a programmer to pitch in. Share a screenshot of a component you'd love using the **Component suggestion** form in [GitHub Issues](https://github.com/cre8tivoz/cauldron/issues), contribute a plain Astro component, or send a small pull request.

Want to run it from source?

```bash
git clone https://github.com/cre8tivoz/cauldron.git
cd cauldron
npm install
npm start
```

For setup details, prerequisites, checks, and packaging, see [CONTRIBUTING.md](CONTRIBUTING.md). For how Cauldron works under the bonnet — architecture, files on disk, security, testing, and releasing — browse [`docs/`](docs/README.md). Community guidelines live in [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and security reports belong in [SECURITY.md](SECURITY.md) rather than a public issue.

## Privacy

Your sites, recents list, and run history stay on your Mac. Cauldron has **no telemetry, no analytics, and no tracking**.

It only goes online when you ask it to:

- load Google Fonts inside site previews or Design directions;
- download site packages when you create or prepare an Astro project;
- send your message to the AI provider you chose with **Your AI key**;
- run your installed AI agent tools or publish to Git, Cloudflare Pages, Vercel, or GitHub Pages using your own local sign-in.

## Licence

MIT. Free to use, remix, and share — see [LICENSE](LICENSE).
