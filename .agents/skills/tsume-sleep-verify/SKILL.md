---
name: tsume-sleep-verify
description: "Run the tsume-sleep verification battery — syntax check, shell-tooling lint, unit tests, docs consistency checker, Plugin Hub contract validator, verification ZIP audit. Use before every commit and release, and whenever plugin code, data or the manifest change."
---

# tsume-sleep verification battery

Run from the repository root. All paths below are relative to it. This battery
is step one of the `tsume-sleep-review-loop` (mandatory before every commit —
see AGENTS.md Conventions); run the loop, not just the battery, when wrapping
up a change.

1. Syntax check:

   ```sh
   node --check tsume-sleep.crosspoint-plugin/plugin.js
   ```

2. Shell tooling lint — must be clean (CI enforces it; locally skip with a
   note if shellcheck isn't installed, CI still checks):

   ```sh
   shellcheck test/sim-test.sh
   ```

3. Unit tests — must pass; do not work around a failure:

   ```sh
   node test/test.js
   ```

4. Docs consistency — release tag vs manifest, relative links/anchors, and
   screen tables vs `plugin.js` (also runs in CI):

   ```sh
   node tools/check_docs.mjs
   ```

5. Contract validation — builds a verification ZIP of exactly the manifest
   `files` allowlist and byte-verifies every member; also enforces the Plugin
   Hub `DETAILS.md` size limits (16 KiB source / 24 KiB rendered HTML, with a
   2 KiB editorial-target warning). This is what CI runs:

   ```sh
   node tools/validate_plugin.mjs --zip dist/tsume-sleep-verify.zip
   ```

6. ZIP audit (before a release) — member set must equal
   `<name>.crosspoint-plugin/` + the manifest files exactly:

   ```sh
   node tools/validate_plugin.mjs --list-zip dist/tsume-sleep-verify.zip
   unzip -l dist/tsume-sleep-verify.zip
   ```

7. Release-day check — the tag being released must match the manifest version
   (CI also runs this on tag pushes):

   ```sh
   node tools/validate_plugin.mjs --expect-tag vX.Y.Z
   ```

Failure handling:

- A unit test failure is a real regression — fix the code, never the test
  expectation unless the test is wrong.
- A validator `[FAIL]` means the payload/manifest is inconsistent — fix it
  before committing. Warnings like "files present in the payload but not
  declared" are bugs too: every file in the payload must be declared in
  `manifest.json`.
