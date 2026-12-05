---
name: tsume-sleep-release
description: "Publish a tsume-sleep release — bump the manifest version, verify, commit, push, tag, create the GitHub release, verify the release. Use when asked to release, tag or publish."
---

# tsume-sleep release

All paths are relative to the repository root. Pi must run from the repo root.

Prerequisite: the release's changes are committed and `git status --short` is
empty (uncommitted work must be sorted out first).

1. Bump `version` in `tsume-sleep.crosspoint-plugin/manifest.json` to the new
   `MAJOR.MINOR.PATCH`. Every runtime change that installed users should receive
   gets a new version — docs-only changes may ride on an already-pending release.
2. Update the publishing notes in `README.md` (the release tag it references)
   and any version references in the docs to the new tag — keep the docs in sync
   (see `tsume-sleep-docs-sync`).
3. Run the verification battery (`tsume-sleep-verify`): unit tests + validator
   `--zip`. The validator must pass with the new version.
4. Commit the version bump + docs with a clear message, then `git push origin main`.
5. Check the tag against the manifest before tagging:

   ```sh
   node tools/validate_plugin.mjs --expect-tag vX.Y.Z
   ```

6. Tag and push (tags are immutable — never reuse or rewrite):

   ```sh
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

7. Write the release notes (what changed, and what was verified — devices,
   simulator, manual checks) to `/tmp/release-notes.md` and create the release:

   ```sh
   gh release create vX.Y.Z --title "vX.Y.Z" \
     --notes-file /tmp/release-notes.md --target main
   ```

   No release assets — the Hub pins the payload to the tag.

8. Verify the release:

   ```sh
   gh release view vX.Y.Z
   git ls-remote origin refs/tags/vX.Y.Z
   gh run list --limit 3
   ```

   The release must be non-draft, non-prerelease, and the tag must exist on
   the remote; CI must be green on the tag.

   The release title must equal the tag name exactly (e.g. `v0.5.1`);
   check it in the `gh release view` output.

Checklist at the end: manifest version == tag == release title ==
README publishing notes == CI green.
