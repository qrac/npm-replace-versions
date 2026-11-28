#!/usr/bin/env node
import { readFile } from "node:fs/promises"
import { stdin, stdout } from "node:process"
import { createInterface } from "node:readline"
import { parseArgs } from "node:util"
import { findManifests, planUpdate, writeUpdate } from "../src/index.js"

const help = `Update and unify package.json versions.

Usage: rev [version] [options]

  --root <path>       Search root (default: current directory)
  --files <patterns>  Target globs (default: **/package.json)
  --ignore <patterns> Additional ignore globs (node_modules is always excluded)
  --deps <names>      Dependency names to update
  -h, --help          Show this help
  -v, --version       Show the CLI version

Lists are comma-separated. You can also repeat --files, --ignore, and --deps.`

/** @param {string[]} values */
function splitList(values) {
  const items = values.flatMap((value) => value.split(","))
  return [...new Set(items.map((item) => item.trim()).filter(Boolean))]
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      root: { type: "string", default: process.cwd() },
      files: { type: "string", multiple: true, default: ["**/package.json"] },
      ignore: { type: "string", multiple: true, default: [] },
      deps: { type: "string", multiple: true, default: [] },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  })
  if (values.help) {
    console.log(help)
    return
  }
  if (values.version) {
    const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"))
    console.log(version)
    return
  }
  if (positionals.length > 1) throw new Error("Expected one version argument. See --help.")

  const manifests = await findManifests(values.root, splitList(values.files), splitList(values.ignore))
  if (!manifests.length) {
    console.log("No package.json found.")
    return
  }

  const terminal = Boolean(stdin.isTTY && stdout.isTTY)
  const input = createInterface({ input: stdin, output: stdout, terminal, crlfDelay: Infinity })
  const lines = input[Symbol.asyncIterator]()
  /** @param {string} message */
  async function ask(message) {
    if (terminal) {
      input.setPrompt(message + " ")
      input.prompt()
    } else {
      stdout.write(message + "\n")
    }
    const { value, done } = await lines.next()
    return done ? undefined : value.trim()
  }

  try {
    let version = positionals.at(0)
    if (version === undefined) {
      const current = (manifests.find(({ name }) => name === "package.json") ?? manifests[0]).data.version
      version = await askVersion(ask, typeof current === "string" ? current : "")
    }
    if (!version) {
      console.log("Cancelled")
      return
    }

    const deps = splitList(values.deps)
    const updates = manifests.map((manifest) => planUpdate(manifest, version, deps))
      .filter(({ changes }) => changes.length > 0)
    if (!updates.length) {
      console.log("No changes needed.")
      return
    }

    for (const { manifest, changes } of updates) {
      for (const change of changes) console.log(`/${manifest.name} ${change}`)
    }
    const answer = await ask("Start overwriting? [Y/n]")
    if (answer === undefined || !/^(?:y(?:es)?)?$/i.test(answer)) {
      console.log("Cancelled")
      return
    }

    for (const update of updates) await writeUpdate(update)
    console.log("✔ Done")
  } finally {
    input.close()
  }
}

/**
 * @param {(message: string) => Promise<string | undefined>} ask
 * @param {string} current
 */
async function askVersion(ask, current) {
  const [major, alpha] = current.split("-alpha.", 2)
  const defaultTag = alpha ? "alpha" : "major"

  let tag
  do {
    tag = (await ask(`Which is the tag of the release? (Major/Alpha) [${defaultTag}]`))?.toLowerCase()
    if (tag === undefined) return
    tag ||= defaultTag
  } while (tag !== "major" && tag !== "alpha")

  const majorInput = await ask(major ? `Major version: [${major}]` : "Major version:")
  if (majorInput === undefined || !(majorInput || major)) return
  const base = majorInput || major
  if (tag === "major") return base

  const alphaInput = await ask(alpha ? `Alpha version: [${alpha}]` : "Alpha version:")
  if (alphaInput === undefined || !(alphaInput || alpha)) return
  return `${base}-alpha.${alphaInput || alpha}`
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
