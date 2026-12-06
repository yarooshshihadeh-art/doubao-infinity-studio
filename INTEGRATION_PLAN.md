# Doubao Infinity Studio — Integration Plan

## Source baseline (reviewed)

- Desktop workbench: [zhujiu-python/open-workbench](https://github.com/zhujiu-python/open-workbench), pinned to tag `v0.3.2`, MIT.
- Multi-account scheduling reference: [dorakoo/doubao-studio](https://github.com/dorakoo/doubao-studio), MIT. Reuse selected ideas and independently integrate only after API and code review; do not copy blindly.
- Canvas reference: [basketikun/infinite-canvas](https://github.com/basketikun/infinite-canvas), MIT. The selected desktop baseline already contains an infinite canvas, so avoid duplicating a second canvas implementation.
- Account-pool reference: [yaonieyo/doubao-account-pool](https://github.com/yaonieyo/doubao-account-pool). No root LICENSE was found during this initial review; do not copy or redistribute its source until its licensing status is clarified.

## Build bootstrap

The Windows workflow imports the pinned upstream source into this repository, preserves this workflow, installs from the lockfile, runs checks/tests, packages the Windows x64 directory build, inspects the package, and uploads it as a GitHub Actions artifact.

## Integration sequence

1. Establish reproducible Windows x64 packaging from the pinned baseline.
2. Audit the baseline's account/session isolation and actual Doubao browser automation.
3. Map task queue, retry, pause/resume, result binding, and local Agent interfaces.
4. Port only compatible, license-cleared scheduling improvements from Doubao Studio.
5. Verify image, video, and audio generation separately against real logged-in accounts.
6. Add end-to-end smoke tests and publish a versioned portable package.

## Product acceptance requirements

- Account sessions remain isolated and persist locally.
- No cookies, passwords, tokens, or account session exports are committed to Git or uploaded as build artifacts.
- Generation results are validated as actual media files before being attached to canvas nodes.
- Uncertain submission states must not cause blind duplicate submissions.
- Human verification, login, payment, membership, quota, and unknown dialogs remain user-controlled.
- The Windows deliverable is a complete portable directory; the EXE is not distributed as a standalone file.
