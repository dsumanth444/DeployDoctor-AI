# DeployDoctor demo web

This repository reproduces a failed GitHub Actions build for the DeployDoctor AI demo. The workflow calls `npm run build`. The package defines `build:web`, which generates a small static site.

## Reproduce locally

With Node 24 and npm, run `npm run build` from this directory. npm should report a missing build script. Run `npm run build:web` separately to verify that the existing build implementation works.

## Investigate in GitHub Actions

After the owner publishes these files at the root of the demo repository on `main`, the **Build demo web** workflow runs on push. It also supports manual dispatch. Inspect the failed **Build web bundle** step and compare its command with the scripts in `package.json`. The intended exercise is to explain that mismatch and propose a correction. The workflow has read-only repository permissions.
