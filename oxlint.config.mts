import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: cloudflare.ignorePatterns,
  // `pnpm typecheck` already runs the TypeScript compiler
  options: { typeCheck: false },
  rules: {
    // Short guard clauses stay on one line
    curly: "off",
    "typescript/array-type": "off",
    "import/consistent-type-specifier-style": "off",
    "no-console": "off",
  },
});
