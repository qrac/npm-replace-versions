# npm-replace-versions

Update package versions across a project or monorepo with one command.

## Installation

Requires Node.js 22.20+ on the 22.x line, or Node.js 24.8 or newer.

```sh
npm install -g npm-replace-versions
```

You can also run it with `npx npm-replace-versions`.

## Usage

```sh
rev 5.1.3 --deps minista
```

```text
/package.json 5.1.2 → 5.1.3
/packages/minista/package.json 5.1.2 → 5.1.3
/packages/create-minista/templates/basic-js/package.json devDependencies.minista 5.1.2 → 5.1.3
Start overwriting? [Y/n]
```

Press Enter or type `y` to apply the changes. Type `n` or press Ctrl+C to cancel. Run `rev` without a version to choose Major or Alpha and enter the new version interactively.

| Option | Default | Description |
| --- | --- | --- |
| `--root <path>` | Current directory | Set the search root. |
| `--files <patterns>` | `**/package.json` | Select files with globs relative to the search root. |
| `--ignore <patterns>` | | Add ignore globs relative to the search root. |
| `--deps <names>` | | Set existing entries for these packages in `dependencies`, `devDependencies`, and `peerDependencies` to `^<version>`. |

Pass a comma-separated list or repeat the option to provide multiple patterns or dependency names. Use forward slashes in glob patterns and quote patterns that your shell could expand. Every `node_modules` directory is skipped, including those inside workspaces. Symbolic links and files reached through symbolic links within the search root are skipped.

## Development

```sh
npm install --package-lock=false
npm run typecheck
npm test
npm run play -- --help
```

The CLI runs directly from the JavaScript source. TypeScript checks the JavaScript and JSDoc types.

## License

MIT

## Credit

- Author [Qrac](https://qrac.jp)
- Organization [QRANOKO](https://qranoko.jp)
