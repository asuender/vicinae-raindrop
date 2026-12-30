#!/usr/bin/env bash
# Exports the last commit to store/ as an npm project, ready to copy into the
# Vicinae store repository. The store does not accept pnpm lockfiles.
set -euo pipefail
cd "$(dirname "$0")"

rm -rf store
mkdir store
git archive HEAD LICENSE README.md assets docs package.json src tsconfig.json ':!src/*.test.ts' | tar -x -C store

# npm refuses to run while devEngines asks for pnpm
git show HEAD:package.json | jq '
  del(.devEngines)
  | .scripts = { build: "vici build", dev: "vici develop", lint: "vici lint", typecheck: "tsc" }
  | .devDependencies |= { "@types/node", "@types/react", typescript }
' > store/package.json

git show HEAD:README.md | sed -E \
  -e '/^## Checks$/,/^## Notes/{/^## Notes/!d;}' \
  -e 's|^You need \[pnpm\].*|You need [Node.js](https://nodejs.org).|' \
  -e 's/^pnpm install/npm install/' \
  -e 's/^pnpm (dev|build)/npm run \1/' \
  > store/README.md

cd store
npm install --package-lock-only
