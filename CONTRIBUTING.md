# Contributing from any harness

Open this repository in T3, Claude Code, Codex or another Git-capable harness. Then follow
[`docs/operating-model.md`](docs/operating-model.md). It covers:

- lanes and rights;
- how to start a session in your own checkout, on your own branch from the latest `main`;
- the definition of done;
- the pull request and QA steps;
- the handoff format.

The engineering rules are in [`AGENTS.md`](AGENTS.md).

Do not reset another contributor's checkout or overwrite their Blender file. A `.blend` has one
holder at a time, claimed with a draft PR.

[`assets/references/README.md`](assets/references/README.md) is the shared image gallery, and every
referenced PNG is in Git. Add original images there with stable names, then update the gallery and
`SHA256SUMS`.

For visual changes, attach the reference, a Blender render and the first untouched frame from the
game. Never commit credentials, and never use real payments or wagers in tests.
