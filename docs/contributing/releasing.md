# Releasing Cauldron

Cauldron ships as an unsigned Apple Silicon zip attached to a GitHub Release. There is no Apple Developer certificate, so code signing and notarisation are not available; that is a settled decision, not something to work around in a release PR. **Cut a GitHub Release on every version bump** (keep version bumps and `v<X.Y.Z>` releases 1:1).

Note that `tauri-mac-smoke` in `.github/workflows/ci.yml` runs **only on manual `workflow_dispatch`** from the Actions tab — it does not run automatically on `v*` tags or branch pushes, and it uploads no Actions artifacts. The release order is: land the version bump on `main`, build and verify the Apple Silicon `.app` zip from that commit on a Mac, then tag `v<X.Y.Z>` and publish its GitHub Release.

Before you start:

- Work from a merged `main` commit with CI green. A release from an unmerged branch names a commit other people cannot fetch.
- Use an Apple Silicon Mac for the release build (`cargo tauri build --target aarch64-apple-darwin --bundles app`).
- Keep the version bump, any README or screenshot changes, and the release notes together as one release story. Don't fold unrelated work into the bump.
- Check the Node version in `.nvmrc`, use npm 12 (`>=12.2.2`), and ensure Rust stable (`>=1.92`, Edition 2024) with `cargo-tauri` is installed.

## The version has to move in five places

| Place                       | What it controls                                                                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `package.json` (`version`)  | The npm package version.                                                                                        |
| `package-lock.json`         | The lockfile version, in both top-level `version` and `packages[""].version`.                                   |
| `Cargo.toml`                | `[workspace.package].version`, inherited by every workspace crate including `src-tauri` (`cauldron-desktop`).   |
| `src-tauri/tauri.conf.json` | The Tauri bundle `version`, written into `Cauldron.app/Contents/Info.plist` as `CFBundleShortVersionString`.    |
| `README.md`                 | The download filename `Cauldron-darwin-arm64-<version>.zip` in the Download section and the first-launch steps. |

Bump npm first so the manifest and lockfile move together:

```bash
npm version <X.Y.Z> --no-git-tag-version
```

That is an npm command, not a repo script, and `--no-git-tag-version` stops npm from creating a Git tag. Next, update `version` in `Cargo.toml` (`[workspace.package]`) and `src-tauri/tauri.conf.json`, update the zip filename in `README.md`, and search the tree for the old version. Historical notes can keep their old numbers; anything describing the current download or package version cannot. Running `npm run check` afterwards refreshes `Cargo.lock` and verifies the workspace compiles cleanly.

## Gate, then build and zip the artifact

Run the full check gate first, then build and zip the Apple Silicon release artifact:

```bash
npm run check
npm run package:zip
```

`npm run package:zip` (`scripts/package-mac-zip.mjs`, which also accepts `--skip-build` to re-zip an existing bundle) checks that `package.json`, `Cargo.toml`, and `src-tauri/tauri.conf.json` share the same version, builds `aarch64-apple-darwin` with `cargo tauri build --target aarch64-apple-darwin --bundles app`, verifies `CFBundleShortVersionString` and `lipo -archs` (`arm64`), zips `Cauldron.app` with `ditto` into `target/aarch64-apple-darwin/release/bundle/macos/Cauldron-darwin-arm64-<version>.zip`, and prints the byte size and SHA-256.

For reference, the manual steps it automates are:

```bash
cargo tauri build --target aarch64-apple-darwin --bundles app
```

`npm run package` runs `cargo tauri build --bundles app` for the host architecture; passing `--target aarch64-apple-darwin` guarantees Apple Silicon output at:

```text
target/aarch64-apple-darwin/release/bundle/macos/Cauldron.app
```

Create the release zip with `ditto` so macOS bundle metadata and symlinks are preserved:

```bash
V="$(node -p "require('./package.json').version")"
APP="target/aarch64-apple-darwin/release/bundle/macos/Cauldron.app"
Z="target/aarch64-apple-darwin/release/bundle/macos/Cauldron-darwin-arm64-${V}.zip"
ditto -c -k --sequesterRsrc --keepParent "$APP" "$Z"
```

The check gate is not optional. `npm run package`, `npm run package:zip`, and `cargo tauri build` run Vite (`vite build --config vite.tauri.config.mts`), which strips TypeScript types without checking them, and they do not run `oxlint`, `oxfmt`, `cargo fmt`, `cargo clippy`, or `cargo test`.

## Verify the zip before publishing

Check the zipped artifact itself, not just `target/`:

```bash
shasum -a 256 "$Z"
stat -f%z "$Z"
rm -rf /tmp/unzipped && mkdir -p /tmp/unzipped
ditto -x -k "$Z" /tmp/unzipped
/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' /tmp/unzipped/Cauldron.app/Contents/Info.plist
lipo -archs /tmp/unzipped/Cauldron.app/Contents/MacOS/cauldron-desktop
CAULDRON_SMOKE=1 /tmp/unzipped/Cauldron.app/Contents/MacOS/cauldron-desktop
```

Confirm all three checks pass:

- `CFBundleShortVersionString` matches `<version>` in `package.json`, `Cargo.toml`, and `src-tauri/tauri.conf.json`.
- `lipo -archs` includes `arm64`.
- Launching with `CAULDRON_SMOKE=1` prints `CAULDRON_SMOKE_OK directions=10 pieces=33 taste_rules=15` and exits `0`. That proves the shipped binary starts and loads the embedded catalogue and window — not that every interactive feature works.

`npm run smoke` is a separate check: it compiles the debug binary (`target/debug/cauldron-desktop`) from source and launches it hidden, rather than testing the unzipped release `.app`. Run the unzipped executable directly as above when verifying a release artifact. If you install the app locally, install from the unzipped copy and archive the previous `/Applications/Cauldron.app` first.

Record the exact byte size and SHA-256 from `stat -f%z` and `shasum -a 256` for the release notes.

## Create the release

Start `notes.md` from GitHub's auto-generated merged PR changelog (`gh api -X POST repos/cre8tivoz/cauldron/releases/generate-notes -f tag_name=v<X.Y.Z> -f target_commitish="$(git rev-parse HEAD)" -f previous_tag_name=v<previous> --jq .body`), then edit the top so the headline items are easy to spot (keeping version bumps and releases 1:1).

The release is the unsigned Mac build, so the title convention is `Cauldron v<X.Y.Z> (Unsigned Mac Build)`. Attach the verified zip and create the release on the merged `main` commit:

```bash
gh release create v<X.Y.Z> "$Z" --repo cre8tivoz/cauldron \
  --target "$(git rev-parse HEAD)" \
  --title "Cauldron v<X.Y.Z> (Unsigned Mac Build)" \
  --notes-file notes.md
```

Release notes should include: a short highlights list above the generated PR changelog; the exact zip name, byte size, and SHA-256; the unsigned first-launch steps (`Open Anyway` in System Settings → Privacy & Security); a verification list naming the commit SHA and the checks actually run on it; a "not proven yet" list; and any known limitation a person will hit on first open. Do not list a check you did not run.

`gh release create` creates the `v<X.Y.Z>` tag on the remote if it does not exist. Because the tag does **not** automatically trigger macOS CI, dispatch `tauri-mac-smoke` manually from the Actions tab if you want an additional runner check on `main` (it uploads no artifacts). After publishing, run `git fetch --tags` so your local checkout sees the new tag, and confirm the attached asset's name, size, and SHA-256 match the zip you verified.

## Failure signals

| Signal                                             | Meaning                                                                             | Action                                                                                               |
| -------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Version mismatch between manifests and `README.md` | One of the five version locations was missed during the bump.                       | Update all five (`package.json`, `package-lock.json`, `Cargo.toml`, `tauri.conf.json`, `README.md`). |
| `CFBundleShortVersionString` is the old version    | The `.app` was built from the wrong commit or `src-tauri/tauri.conf.json` is stale. | Fix the version, commit on `main`, and rebuild.                                                      |
| `lipo -archs` does not include `arm64`             | Built for the wrong architecture.                                                   | Rebuild with `cargo tauri build --target aarch64-apple-darwin --bundles app`.                        |
| `CAULDRON_SMOKE_FAIL` or non-zero exit             | The unzipped binary failed to initialise the window or embedded catalogue.          | Do not publish. Read the stderr output printed by the launch.                                        |
| `git rev-parse v<X.Y.Z>` fails just after release  | The tag exists on the remote but not in your checkout.                              | Run `git fetch --tags`, then compare the tag commit to `main`.                                       |
