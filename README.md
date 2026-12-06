# Doubao Infinity Studio

Windows x64 portable desktop application for a Doubao-assisted infinite canvas.

## Build status

This repository is newly initialized. The application source package has not yet been committed, so the Windows workflow cannot produce an executable until the project source (including `package.json` and lockfile) is added.

## Cloud build

The GitHub Actions workflow in `.github/workflows/windows-portable.yml` runs on pushes to `main` and can also be started manually. It installs dependencies on a Windows runner and invokes the Electron Builder portable x64 target. The workflow uploads the generated installer-free EXE as a downloadable Actions artifact.

## Expected project scripts

The source project should provide a reproducible npm lockfile (`package-lock.json`) and a `build` script. Electron Builder must be included in devDependencies and configured for a Windows `portable` target. The workflow invokes `npx electron-builder --win portable --x64` after `npm run build`.

## Important capability boundary

Doubao account/session detection and UI-driven image, video, or audio generation depend on the installed Doubao client, its current UI, and user authorization. They must be validated on a real Windows machine. The build pipeline alone does not prove those integrations work.
