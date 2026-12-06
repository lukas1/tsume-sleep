# tsume-sleep agent guide

A CrossPoint reader plugin that writes random tsumeshogi puzzle pages to
`/.sleep/` for the reader's Custom sleep screen. Pure JS + JSON + data files in
`tsume-sleep.crosspoint-plugin/` — no build step. Run pi from this directory;
it is the repository root.

## Session start

- `git status --short`, `git log --oneline -3`, `git tag -l`
- Check the manifest version: `python3 -c "import json; print(json.load(open('tsume-sleep.crosspoint-plugin/manifest.json'))['version'])"`
- Read `README.md` and the plugin's `README.md` when the task touches docs or
  user-facing behavior; read `docs/DEVELOPMENT.md` for technical tasks
  (architecture, firmware API, data pipeline, simulator testing).

## Environment

`env.local.sh` (gitignored, machine-local — copy from `env.local.sh.example`)
holds the overrides for the simulator tooling (checkout paths, `PIO`,
`CHROME_BIN`, `SIM_PROGRAM`). It is **not** sourced automatically. Before
running simulator tooling, source it in the same command:

```sh
source env.local.sh 2>/dev/null   # no-op if the file does not exist
```

Environment variables do not persist across bash calls, so sourcing must happen
in the same command as the tooling invocation. Without `env.local.sh` the
tooling works with defaults (sibling layout, `pio` from PATH, Chrome from PATH).

## Commands

```sh
node --check tsume-sleep.crosspoint-plugin/plugin.js   # syntax
shellcheck test/sim-test.sh                            # shell tooling lint
node test/test.js                                      # unit tests
node tools/check_docs.mjs                              # docs consistency
node tools/validate_plugin.mjs --zip dist/tsume-sleep-verify.zip  # contract + ZIP audit
```

These run in CI on every push, PR and release — the validator also checks the
release tag against the manifest on tag pushes. See the `tsume-sleep-verify`
skill for the full battery.

## Payload discipline

`tsume-sleep.crosspoint-plugin/` is the **only** installable payload.
`manifest.json`'s `files` array is the allowlist — every entry must exist, and
nothing outside the payload may be referenced by it. Dev files (`test/`,
`tools/`, `.agents/`, `assets/`, `docs/`, `.github/`, `dist/`) live outside
the payload and never ship. Do not put skills, docs or tooling inside the payload.

## Conventions

- Version: `MAJOR.MINOR.PATCH` in the manifest. Every runtime change that
  installed users should receive gets a new version, a new tag and a new release.
- Tags are immutable; never reuse or rewrite one. Releases are non-draft,
  non-prerelease, with no assets (the Hub pins the payload to the tag).
- Docs follow one normative owner per fact: the payload `README.md` is
  canonical for user-facing behavior, `docs/DEVELOPMENT.md` (repo-only)
  canonical for technical detail, and the payload `DETAILS.md` is the short
  on-device Plugin Hub description (keep it ≤ 2 KiB — the Hub skips plugins
  whose `DETAILS.md` exceeds 16 KiB, and renders it to ≤ 24 KiB of HTML);
  the root `README.md` links to them, skills carry procedures — see
  `tsume-sleep-docs-sync`. Machine-checked with
  `node tools/check_docs.mjs` (release tag vs manifest, links, screen tables)
  and `node tools/validate_plugin.mjs` (contract + details size limits).
- Commits: one logical change per commit, why-first message with test evidence
  (see `tsume-sleep-commit`). Push only when explicitly asked.
- Review loop: after making any tracked-file change (code, CI, docs, skills,
  data), run the `tsume-sleep-review-loop` skill before committing or handing
  off — including when the change was tiny. The user should never have to ask
  for it.

## Safety rules

- Never delete user files. The plugin only removes `tsume-sleep-NN.bmp` files;
  sleep folders are only ever touched via the backup-first logic in `plugin.js`.
- `env.local.sh` must never be committed — it is gitignored; verify with
  `git status --short` before committing.

## Skills

Repo-local skills live in `.agents/skills/` (loaded at session start):

- `tsume-sleep-verify` — pre-commit/pre-release verification battery
- `tsume-sleep-review-loop` — parent-orchestrated review loop after changes
- `tsume-sleep-simulator-test` — simulator build/run/verify (sources env.local.sh)
- `tsume-sleep-release` — version bump, tag, GitHub release
- `tsume-sleep-commit` — structured commits
- `tsume-sleep-visual-check` — headless rendering check (sources env.local.sh)
- `tsume-sleep-docs-sync` — README/DEVELOPMENT/DETAILS consistency
- `tsume-sleep-firmware-api` — firmware web API quirks reference
- `tsume-sleep-solutions-format` — .solutions format + custom pack import
