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


## Local Doubao client discovery — implementation status

The desktop app now has a Windows-only, read-only process-presence scanner exposed at `GET /api/desktop/doubao-local` and displayed in the account sidebar. It checks the Windows process table for the Doubao desktop executable and refreshes automatically; manual refresh bypasses the short cache.

This is intentionally **not account discovery**. The scanner does not read Chromium profile databases, cookies, tokens, passwords, or private app storage. A running process does not prove a user is logged in. The current result therefore reports `accountDiscovery: unsupported` and `profileAccess: not-attempted`.

The following requested capabilities remain blocked pending a supported local integration surface from the Doubao client or explicit documented API:
- Resolve authenticated account identity and nickname from the official client.
- Read subscription tier and remaining quota.
- Detect logout for each official-client account.
- Submit image, video, and audio jobs through the official client's existing authenticated session.

The existing isolated Electron account sessions, generation drivers, queue, and canvas result handling remain unchanged. Do not label this process-presence scanner as a completed implementation of the six-point auto-account requirement.


### User-provided client build and next integration gate

The user-provided About screenshot identifies the installed client as **豆包工作电脑版 2.39.21_win_34805** (displayed product version 2.39.21). This is a user-observed version, not a version read from the executable by the app.

The local discovery module now probes only the loopback CDP version/list endpoints on `127.0.0.1:9222` after detecting the process. It returns the Chromium version and count of page targets only; it never returns target URLs, titles, WebSocket debugger URLs, cookies, tokens, or page contents. The UI distinguishes a running client from an enabled CDP endpoint.

If CDP is not enabled, the user must explicitly close the client and relaunch it with `--remote-debugging-port=9222` on its shortcut/command line. Never add `--remote-allow-origins=*`. Enabling CDP grants local programs that can reach the port broad access to the client UI and conversations; keep it bound to loopback and close the client when not using the integration.

A community CDP implementation found during research documents selectors tested against client 2.37.18, not the user's 2.39.21 build. Its approach is an unofficial, UI-automation integration, not an official personal-account API. Do not reuse its selectors or mark account discovery as working until they are checked against the 2.39.21 UI with the user's explicit approval. The current CI tests the process and CDP-discovery boundary only, not real-client selectors or account identity extraction.
