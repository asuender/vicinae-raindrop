# Agent instructions

Vicinae extension for searching Raindrop bookmarks. See `README.md` for setup and commands.

- Run `pnpm check` before you finish. It runs the type checker, linters, format check and tests.
- Use `pnpm`, not `npm`. Write scripts in TypeScript: Node runs `.ts` files directly.
- `package.json` is also the Vicinae extension manifest. Each entry in `commands` needs a matching `src/<name>.tsx`.
- Do not add `"type": "module"` to `package.json`. `vici build` copies the file next to its CommonJS output, so the built extension would not load.
- If pnpm stops on a dependency's install script, decide whether it is needed and record the answer under `allowBuilds` in `pnpm-workspace.yaml`.
