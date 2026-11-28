import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const cli = fileURLToPath(new URL("../bin/cli.js", import.meta.url))

/** @param {import("node:test").TestContext} t */
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "rev-test-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

/**
 * @param {string} root
 * @param {string} name
 * @param {object | string} contents
 */
async function manifest(root, name, contents) {
  const path = join(root, name, "package.json")
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, typeof contents === "string" ? contents : JSON.stringify(contents))
  return path
}

/**
 * @param {string} root
 * @param {string} input
 * @param {...string} args
 */
function run(root, input, ...args) {
  return spawnSync(process.execPath, [cli, "--root", root, ...args], {
    input,
    encoding: "utf8",
    timeout: 10_000,
  })
}

test("updates a monorepo and excludes node_modules at every depth even with custom globs", async (t) => {
  const root = await fixture(t)
  const rootPackage = await manifest(root, ".", '{\r\n\t"version": "5.1.2"\r\n}\r\n')
  const workspace = await manifest(root, "packages/minista", { version: "5.1.2" })
  const template = await manifest(root, "packages/create-minista/templates/basic-js", {
    devDependencies: { minista: "^5.1.2", untouched: "1.0.0" },
  })
  const dependency = await manifest(root, "packages/minista/node_modules/magic-string", { version: "1.4.5" })
  const installed = await manifest(root, "node_modules/not-a-target", "{ invalid JSON")
  const ignored = await manifest(root, "packages/minista/test/fixtures/basic", "{ invalid JSON")
  const similarName = await manifest(root, "packages/not-node_modules", { version: "5.1.2" })
  await symlink(join(root, "packages/minista/node_modules/magic-string"), join(root, "alias"), "junction")

  const result = run(root, "yes\n", "5.1.3", "--deps", "minista", "--ignore", "**/test",
    "--files", "**/package.json", "--files", "packages/minista/node_modules/magic-string/package.json,alias/package.json")

  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /\/packages\/minista\/package\.json 5\.1\.2 → 5\.1\.3/)
  assert.match(result.stdout, /devDependencies\.minista 5\.1\.2 → 5\.1\.3/)
  assert.doesNotMatch(result.stdout, /magic-string|alias|fixtures|not-a-target/)
  assert.equal(await readFile(rootPackage, "utf8"), '{\r\n\t"version": "5.1.3"\r\n}\r\n')
  assert.equal(await readFile(workspace, "utf8"), '{"version":"5.1.3"}')
  assert.equal(await readFile(template, "utf8"), '{"devDependencies":{"minista":"^5.1.3","untouched":"1.0.0"}}')
  assert.equal(await readFile(dependency, "utf8"), '{"version":"1.4.5"}')
  assert.equal(await readFile(installed, "utf8"), "{ invalid JSON")
  assert.equal(await readFile(ignored, "utf8"), "{ invalid JSON")
  assert.equal(await readFile(similarName, "utf8"), '{"version":"5.1.3"}')
})

test("cancels on explicit rejection and when input ends before confirmation", async (t) => {
  const root = await fixture(t)
  const path = await manifest(root, ".", { version: "1.0.0" })

  for (const input of ["n\n", ""]) {
    const result = run(root, input, "2.0.0")
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /1\.0\.0 → 2\.0\.0/)
    assert.match(result.stdout, /Cancelled/)
    assert.equal(await readFile(path, "utf8"), '{"version":"1.0.0"}')
  }
})

test("uses the root version and alpha defaults in interactive mode", async (t) => {
  const root = await fixture(t)
  const path = await manifest(root, ".", { version: "2.0.0-alpha.1" })
  await manifest(root, "examples/first", { version: "9.0.0" })

  const result = run(root, "\n\n2\n\n")
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /2\.0\.0-alpha\.1 → 2\.0\.0-alpha\.2/)
  assert.equal(await readFile(path, "utf8"), '{"version":"2.0.0-alpha.2"}')
})

test("leaves existing files alone when their versions already match", async (t) => {
  const root = await fixture(t)
  const path = await manifest(root, ".", '{ "version": "1.0.0", "dependencies": { "dep": "^1.0.0" } }\n')

  const result = run(root, "\n", "1.0.0", "--deps=dep")
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /No changes needed\./)
  assert.doesNotMatch(result.stdout, /Start overwriting/)
  assert.equal(await readFile(path, "utf8"), '{ "version": "1.0.0", "dependencies": { "dep": "^1.0.0" } }\n')
})
