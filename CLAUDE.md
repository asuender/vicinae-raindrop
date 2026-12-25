# Agent instructions

Vicinae extension for searching Raindrop bookmarks. See `README.md` for setup and commands.

- `pnpm check` runs the type checker, linters, format check and tests. A Stop hook runs it whenever you finish.
- After significant changes, such as a new feature or a new request to Raindrop, check the extension against Vicinae's store rules with the `extension-reviewer` skill.
- Use `pnpm`, not `npm`. Write scripts in TypeScript: Node runs `.ts` files directly.
- `package.json` is also the Vicinae extension manifest. Each entry in `commands` needs a matching `src/<name>.tsx`.
- Do not add `"type": "module"` to `package.json`. `vici build` copies the file next to its CommonJS output, so the built extension would not load.
- If pnpm stops on a dependency's install script, decide whether it is needed and record the answer under `allowBuilds` in `pnpm-workspace.yaml`.
