# Operating model

How work is assigned, done, checked and handed over in this repository. It applies to every session
(Claude, Codex, ERNIE, T3 or a person) and every harness. If another document disagrees with this
one about process, this one wins. `AGENTS.md` holds the engineering rules (security, Blender, the
first untouched frame), and those still apply in full.

## 1. Lanes and rights

Each path belongs to exactly one lane. [`.github/lanes.json`](../.github/lanes.json) is the source of
truth, and the first rule that matches a path wins. A session is given one or more lanes and may
change only files in them. CI enforces this: the **Lanes** check
([`scripts/lane-check.mjs`](../scripts/lane-check.mjs)) fails a pull request when it:

- has no `Lane:` line;
- names a lane that does not exist or that no changed file uses;
- changes a file outside its declared lanes;
- changes a file that no rule matches. Add the rule in the same PR.

| Lane | Owns | Typical work |
|---|---|---|
| `world-art` | `blender/`, `assets/`, `exports/`, `app/public/`, `docs/art-direction/`, `docs/references/`, `docs/ASSETS.md`, `ASSET_CREDITS.md`, `BLENDER_GUIDE.md`, `.claude/` | Scenes, kits, bakes, exported slice, reference art |
| `client` | the rest of `app/` (`src/`, `e2e/`, build config) | Renderer, HUD, controls, client tests |
| `server` | `server/` | Identity, ownership, payments, catalogues, migrations |
| `contracts` | `shared/` | Data contracts read by Blender, client and server |
| `tooling` | `scripts/`, `.github/`, `demo/`, `.gitignore`, `.env.example`, `DEPLOY.md`, `SETUP.md` | Build and check scripts, CI, repository config |
| `docs` | the rest of `docs/`, root `*.md`, `LICENSE` | Plans, specs, architecture, process |

Shared records (`PROGRESS.md`, `STATUS.md`, `docs/evidence/**`) may be updated under any lane.

Rules that go with the lanes:

- **One intent per PR.** A PR that needs three lanes is usually three PRs. Contract changes go first
  in their own `contracts` PR, and consumers follow.
- **Binary files have one holder at a time.** Before editing a `.blend`, open a draft PR that names
  the file. Nobody else edits it until that PR merges or closes. `nervix_city_district_01.blend` is
  never written by automation. It must stay byte-identical, and automation touches only
  `NERVIX_MANAGED`.
- **Rights are not escalation.** No lane may spend money, touch personal data, rotate or reveal
  secrets, or take an irreversible step: deleting a repository, force-pushing `main`, or deploying to
  production. Those need Dan's explicit approval for that action.

## 2. Starting a session

Do these in order before changing anything:

1. **Get a work order** (section 3). Without one, do read-only work only.
2. **Use your own checkout.** Create a new worktree or clone on a branch named `<type>/<short-name>`
   from the latest `origin/main`. Never work in another session's checkout, and never reset or clean
   one.
3. **Read** `AGENTS.md`, this file, `STATUS.md`, and the plan item you were given. Read other
   documents only when the work needs them (section 7).
4. **Check the ground.** Run `git fetch` and look at open PRs (`gh pr list`). Make sure nobody holds
   the files you need (lanes, binary claims).
5. **Check the disk.** Run `danslab-workflow status` on the Studio. If the guard holds, build on the
   Mac mini through `duo` (`~/.config/agent-context/duo.md`). Never bypass the guard.

## 3. Work orders

A work order is the brief a session starts from. It has:

```
Work order: <plan item id, e.g. D2>
Lane: <lanes>
Goal: <one sentence: the observable result>
Done when: <the checks that prove it; see section 4>
Out of scope: <what not to touch>
Handoff to: <who reads the result>
```

Work orders come from the plan of record (section 7). Work the plan does not list starts with a
`docs` PR that adds it to the plan.

## 4. Definition of done

A change is done when every item applies and holds:

- [ ] **Tests first.** A failing test reproduces the bug or specifies the feature, and now passes.
      Tests check behaviour, not just syntax.
- [ ] **All local checks pass** for the lanes touched:
      - `client`: in `app/`: `pnpm typecheck`, `pnpm test`, and the relevant Playwright spec (`pnpm e2e`);
      - `server`: in `server/`: `pnpm test` against a local Postgres (CI fails on skipped tests);
      - `world-art`/`tooling`: `python3 -m unittest discover -s blender/tests`, `node --test blender/tests/*.mjs`, `node --test scripts/*.test.mjs`, `node scripts/check-world.mjs`.
- [ ] **Generated outputs are rebuilt, not edited.** The slice is produced by
      `node scripts/build-district.mjs` ([`district-build.md`](district-build.md)), and its stamp must
      verify.
- [ ] **Visual changes** carry the reference, a Blender render and the first untouched frame, and they
      pass the first-frame gate (`AGENTS.md`).
- [ ] **Docs updated in the same PR** when behaviour, commands or contracts change.
- [ ] **CI green** on the head commit, including **Lanes**.
- [ ] **Commit-bound QA recorded** for the head commit (section 5).
- [ ] **Open gaps stated.** Anything not done or not verified is listed in the PR. Nothing is called
      done that was not run.

## 5. Pull request and QA

1. Make small commits with an intent-first message (`feat:`, `fix:`, `test:`, `docs:`, `refactor:`,
   `chore:`, `perf:`, `ci:`) and no co-author trailer.
2. Push the branch and open the PR from the template
   ([`.github/pull_request_template.md`](../.github/pull_request_template.md)). Fill in the `Lane:`
   and `Work order:` lines.
3. Wait for CI. When it fails, fix the code, or fix the test if the test is wrong. Never weaken a
   check, a baseline or a floor to get green.
4. Run QA on the head commit. This means a review of the diff against the work order and the
   definition of done, plus the evidence. A different session or model does the review when the
   change touches money, auth, contracts or the build pipeline. Record it:

   ```sh
   danslab-workflow qa-record --pr <n> --evidence qa.json   # from a clean checkout at the PR head
   danslab-workflow qa-check --pr <n>                       # must print "ok": true before merging
   ```

   `qa.json` is the evidence record. Keep it outside the repository, for example in your scratch
   directory:

   ```json
   {
     "tested_sha": "<full 40-character head commit, captured before testing>",
     "reviewer": "<session or model that did the QA>",
     "verdict": "pass",
     "checks": [{ "command": "node --test scripts/*.test.mjs", "result": "pass", "evidence": "47 pass, 0 fail" }],
     "findings": []
   }
   ```

   A `pass` verdict needs at least one passed check, no failed checks and no unresolved findings.

   The record is bound to the head commit, and a new push needs a new record. It can only be made
   while the PR is open. Run each command on its own, or with `set -o pipefail`, so that a failure
   cannot pass silently through a pipe. A failed `qa-check` blocks the merge.
5. Merge with a merge commit once CI is green and `qa-check` passes. The author may merge their own
   PR. `main` is merge-only: no direct pushes, force-pushes or amended published commits.
6. After merging, update `STATUS.md` (and `PROGRESS.md` for milestones), delete the branch and remove
   your worktree.

## 6. Handoff

A session that stops before its work order is done writes the handoff in its PR description, or in a
draft PR if nothing is ready to merge. Use this format:

```
State: <branch, head commit, what is merged / pushed / local-only>
Done: <items finished, with the evidence>
Next: <the exact next command or step>
Open: <failures with their exact error text, unverified claims, decisions waiting on Dan>
Running: <background jobs, where they log, how to check them>
```

The next session starts from that handoff and the plan, not from chat history.

## 7. Where things are

| Need | Document |
|---|---|
| Engineering rules, security, the first-frame rule | [`AGENTS.md`](../AGENTS.md) |
| Process (this file) | `docs/operating-model.md` |
| Plan of record: phases, items, order | [`docs/architecture/world-platform.md` section 10.0](architecture/world-platform.md#100-plan-of-record) (old ids: [`docs/BUILD_PLAN.md`](BUILD_PLAN.md)) |
| Live status | [`STATUS.md`](../STATUS.md), and [`PROGRESS.md`](../PROGRESS.md) for the milestone log |
| Product specification | [`docs/MASTER_PROMPT.md`](MASTER_PROMPT.md), [`docs/PRODUCT_BRIEF.md`](PRODUCT_BRIEF.md) |
| Platform architecture and threat model | [`docs/architecture/world-platform.md`](architecture/world-platform.md) |
| District data contract | [`docs/architecture/district-spec.md`](architecture/district-spec.md) |
| Building the slice from Blender | [`docs/district-build.md`](district-build.md) (lands with phase B) |
| Asset rules and credits | [`docs/ASSETS.md`](ASSETS.md), [`ASSET_CREDITS.md`](../ASSET_CREDITS.md) |
| Deploy and public demo | [`DEPLOY.md`](../DEPLOY.md) |
| Lanes (machine-readable) | [`.github/lanes.json`](../.github/lanes.json) |
