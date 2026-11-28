import { chmod, glob, lstat, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises"
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from "node:path"

/** @typedef {Record<string, unknown>} JsonObject */
/** @typedef {{ path: string, name: string, source: string, data: JsonObject }} Manifest */
/** @typedef {{ manifest: Manifest, data: JsonObject, changes: string[] }} Update */

const dependencyFields = ["dependencies", "devDependencies", "peerDependencies"]

/**
 * @param {unknown} value
 * @returns {value is JsonObject}
 */
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

/** @param {string} path */
function hasNodeModules(path) {
  return path.split(sep).some((segment) => segment.toLowerCase() === "node_modules")
}

/**
 * @param {string} path
 * @param {string[]} patterns
 */
function matchesIgnore(path, patterns) {
  if (!patterns.length) return false
  const candidate = path.split(sep).join("/")
  for (let part = candidate; part !== "."; part = posix.dirname(part)) {
    if (patterns.some((pattern) => posix.matchesGlob(part, pattern))) return true
  }
  return false
}

/**
 * @param {string} root
 * @param {string[]} files
 * @param {string[]} ignore
 * @returns {Promise<Manifest[]>}
 */
export async function findManifests(root, files, ignore) {
  if (!files.length) return []
  const cwd = await realpath(root)
  if (hasNodeModules(cwd)) return []

  const ignorePatterns = ignore.map((pattern) => pattern.replace(/^\.\/+|\/+$/g, ""))
  /** @param {string} path */
  const exclude = (path) => hasNodeModules(path) ||
    matchesIgnore(relative(cwd, resolve(cwd, path)), ignorePatterns)
  const paths = new Set()

  for await (const match of glob(files, { cwd, exclude })) {
    const path = resolve(cwd, match)
    const name = relative(cwd, path)
    if (!name || name === ".." || name.startsWith(`..${sep}`) || isAbsolute(name)) continue
    // Check final matches too, including literal paths supplied in --files.
    if (exclude(name)) continue
    if (!(await lstat(path)).isFile() || (await realpath(path)) !== path) continue
    paths.add(name)
  }

  return Promise.all([...paths].sort().map(async (name) => {
    const path = join(cwd, name)
    const source = await readFile(path, "utf8")
    try {
      /** @type {unknown} */
      const data = JSON.parse(source.replace(/^\uFEFF/, ""))
      if (!isObject(data)) throw new Error("Expected a JSON object")
      return { path, name: name.split(sep).join("/"), source, data }
    } catch (error) {
      throw new Error(`Cannot read /${name}: ${error instanceof Error ? error.message : error}`)
    }
  }))
}

/**
 * @param {Manifest} manifest
 * @param {string} version
 * @param {string[]} deps
 * @returns {Update}
 */
export function planUpdate(manifest, version, deps) {
  const data = { ...manifest.data }
  const changes = []
  if (typeof data.version === "string" && data.version && data.version !== version) {
    changes.push(`${data.version} → ${version}`)
    data.version = version
  }

  const range = `^${version}`
  for (const field of dependencyFields) {
    const dependencies = data[field]
    if (!isObject(dependencies)) continue
    let updated
    for (const dep of deps) {
      if (!Object.hasOwn(dependencies, dep)) continue
      const previous = dependencies[dep]
      if (typeof previous !== "string" || previous === range) continue
      changes.push(`${field}.${dep} ${previous.replace(/^\^/, "")} → ${version}`)
      updated ??= { ...dependencies }
      updated[dep] = range
    }
    if (updated) data[field] = updated
  }
  return { manifest, data, changes }
}

/** @param {Update} update */
export async function writeUpdate({ manifest: { path, source }, data }) {
  const eol = source.includes("\r\n") ? "\r\n" : "\n"
  const indent = source.match(/\r?\n([ \t]+)"/)?.[1] ?? ""
  const bom = source.startsWith("\uFEFF") ? "\uFEFF" : ""
  const ending = source.endsWith("\n") ? eol : ""
  const next = bom + JSON.stringify(data, null, indent).replaceAll("\n", eol) + ending

  const tempDir = await mkdtemp(join(dirname(path), ".rev-"))
  const tempPath = join(tempDir, "package.json")
  try {
    const entry = await lstat(path)
    await writeFile(tempPath, next)
    await chmod(tempPath, entry.mode & 0o777)
    if (!entry.isFile() || (await realpath(path)) !== path || (await readFile(path, "utf8")) !== source) {
      throw new Error(`File changed after preview: ${path}`)
    }
    await rename(tempPath, path)
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}
