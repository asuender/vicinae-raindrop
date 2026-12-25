# Raindrop for Vicinae

A [Vicinae](https://github.com/vicinaehq/vicinae) extension that searches your [Raindrop](https://raindrop.io) bookmarks.

## Setup

You need [pnpm](https://pnpm.io/installation). It downloads the right Node version for you.

```sh
pnpm install
pnpm dev    # run the extension in development mode
pnpm build  # build it and install it into Vicinae
```

On first launch, the extension asks for a Raindrop API token. Create an app in the [Raindrop integration settings](https://app.raindrop.io/settings/integrations) and copy its test token. The token can then be changed under the Vicinae settings.

## Checks

```sh
pnpm check         # everything below, as in CI
pnpm typecheck
pnpm lint          # code and extension manifest
pnpm format:check  # `pnpm format` fixes the formatting
pnpm test
```

## Notes & Limitations

- Raindrop also supports [OAuth2](https://developer.raindrop.io/v1/authentication/token), but a full login flow seems unjustified for a single search command. This extension uses a test token instead.
- The extension only searches bookmarks. Editing existing ones may come later. To add new ones, one of the official browser extensions will be better suited.

## Contribution

There won't be any contribution guidelines for this project as of now. If you have suggestions on the code, just open up a PR!

## License

MIT
