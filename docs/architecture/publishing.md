# Publishing: Git, static export and one-click hosts

Publishing in Cauldron is deliberately quiet.

Nothing is committed or uploaded unless the person asks. Nothing is invented when a host does not answer.

The code lives in `crates/cauldron-quality/src/{publishing,build}.rs`, `src-tauri/src/commands/quality.rs`, and `src/components/PublishPanel.tsx`.

## What the app reads from Git

`repo_state()` (`crates/cauldron-quality/src/publishing.rs`) runs read-only Git commands inside the site folder with `GIT_TERMINAL_PROMPT=0` (10-second timeout; 5 seconds for `git config --get`).

A site counts as a repository only when `git rev-parse --show-toplevel` resolves equal to the site root. The panel shows the branch, changed files (from `git status --porcelain -z`, parsed by `parse_porcelain_z()` so spaces, non-ASCII names, and renames survive), last commit subject, resolved push remote, and unpushed commit count.

`resolve_push_remote()` checks, in order:

- `branch.<name>.pushRemote`
- `remote.pushDefault`
- `branch.<name>.remote`
- `origin`
- the only remote, when there is exactly one

Multiple remotes with no chosen one leaves no remote selected. A configured remote is never assumed reachable until a push is attempted.

## The local Git flow

The panel exposes Commit, Commit and push, and Upload commits — all backed by `publish_git()` (`crates/cauldron-quality/src/publishing.rs`, 60-second timeout for writes). The person types the commit message; Cauldron never invents one.

Before writing, `check_publish_preconditions()` refuses when:

- the folder is not a Git repository;
- edits remain in unsaved editor buffers (`unsaved_buffers > 0`);
- recovery drafts exist or cannot be read cleanly (`load_drafts`);
- nothing has changed and nothing is unpushed;
- changes exist with an empty commit message.

Git runs with `GIT_TERMINAL_PROMPT=0`. With changes, Cauldron runs `git add -A` and `git commit -m <trimmed message>`. When pushing, it uses `git push` if an upstream exists, or `git push --set-upstream -- <remote> <branch>` (validating refs with `is_safe_git_ref_arg()` and refusing detached `HEAD`). Ordinary publishing never force-pushes.

`PublishResult` reports `committed` and `pushed` separately, so a local commit followed by a failed push is shown cleanly on two lines rather than collapsed into a generic failure.

## The static build and export path

Static export and all three host deploys start with `build_site()` (`crates/cauldron-quality/src/build.rs`), which runs the site's own package manager (`pnpm`, `yarn`, or `npm`) with `run build`, `CI=1`, `FORCE_COLOR=0`, `NO_COLOR=1`, and a 300-second timeout (`BUILD_TIMEOUT`).

The output directory comes from a plain, safe `outDir` in Astro config (`resolve_astro_out_dir`), falling back to `dist/` and refusing protected folders (`src`, `public`, `.git`, `node_modules`, `.astro`, `.cauldron`). A build succeeds only with exit status zero and an existing output directory. `export_static_site()` returns `distPath`; `cauldron_export_static` then starts a loopback preview server (`serve_dist`) and opens `previewUrl` in the default browser via `tauri-plugin-opener` (returning `previewUrl`, `opened`, and `openProblem`, and skipping auto-open under `CAULDRON_SMOKE=1` or `CAULDRON_BACKGROUND_TEST=1`). `cauldron_open_dist_folder` opens the built folder in Finder. Each host deploy rebuilds first and verifies `index.html` exists so a stale `dist/` cannot be uploaded.

## The three one-click hosts

Cauldron stores no host token. Each deploy inherits the person's local environment and uses a CLI they have already authenticated with.

### Cloudflare Pages

`deploy_cloudflare_pages()` builds the site, verifies `index.html`, optionally creates `wrangler.toml` (`compatibility_date = "2026-11-09"`, `pages_build_output_dir`), and runs `wrangler pages deploy <out_rel> --project-name <slug> --branch main` with a 120-second timeout. Authentication comes from `wrangler login` or `CLOUDFLARE_API_TOKEN` in the environment.

### Vercel

`deploy_vercel()` builds the site, verifies `index.html`, stages the output into a unique temp directory `<temp>/cauldron-vercel-<pid>-<nanos>/<slug>` (skipping symlinks, cleaned up via RAII `TempDirCleanup`) so Vercel derives the chosen project name, and runs `vercel deploy <staging_dir> --prod --yes` with `VERCEL_TELEMETRY_DISABLED=1` and a 180-second timeout. Authentication comes from `vercel login` or `VERCEL_TOKEN` in the environment.

### GitHub Pages

`deploy_github_pages()` runs:

1. `gh auth status` (15-second timeout; missing `gh` or failed auth returns `isAuthError: true`).
2. Target repository resolution from `origin` or `gh api user --jq .login` plus the site slug (`resolve_github_repo_target`, `is_safe_github_repo_slug`), followed by `gh repo view` and `gh repo create <slug> --public` if missing.
3. `build_site()` and staging into a temp directory (`cauldron-ghpages-<pid>-<nanos>`), rewriting root-relative HTML and CSS paths via `rewrite_github_pages_base()` for project sites (skipped for `<owner>.github.io` or when `CNAME` is present), and writing `.nojekyll`.
4. Inside the staging folder (60s per step): `git init -b gh-pages`, commit `"Deploy static site to GitHub Pages"`, and force-push `gh-pages` using `gh auth git-credential` (never touching the site's own branch).
5. `gh api repos/<slug>/pages` to enable or update legacy Pages serving from `gh-pages` at `/`.

## How failures are surfaced

Each host maps CLI output to explicit error categories and sets `isAuthError`:

- **Cloudflare Pages:** matches `cloudflare_api_token`, `wrangler login`, `unauthorized`, or `401`.
- **Vercel:** matches `not authenticated` or `vercel login`.
- **GitHub Pages:** catches missing `gh` or failed `gh auth status`.

The panel surfaces auth errors as a setup prompt with the exact CLI login command (`npx wrangler login`, `npx vercel login`, or `gh auth login`). Other failures display the problem message and a bounded log.

## No fake live URL

No live URL is fabricated. Output parsers extract only URLs actually printed by the host CLI (`https://[A-Za-z0-9.-]+\.pages\.dev[^\s]*`, `https://[A-Za-z0-9.-]+\.vercel\.app[^\s]*`, or GitHub's Pages URL). A link is rendered only when the deploy succeeded and the host reported a real address; otherwise the panel notes that the address was not reported and directs the person to the host dashboard.
