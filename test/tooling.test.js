import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = relative => readFileSync(path.join(root, relative), 'utf8')
const pkg = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))
const biome = JSON.parse(read('biome.json'))
const developer = read('CODE_OF_CONDUCT.md')
const editorConfig = read('.editorconfig')
const gitAttributes = read('.gitattributes')

test('Biome is pinned exactly in package and lock metadata with explicit format and lint commands', () => {
  const version = pkg.devDependencies['@biomejs/biome']
  assert.match(version, /^2\.6\.12$/)
  assert.equal(lock.packages[''].devDependencies['@biomejs/biome'], version)
  assert.equal(lock.packages['node_modules/@biomejs/biome'].version, version)
  assert.equal(pkg.scripts.format, 'biome check --write .')
  assert.equal(pkg.scripts['format:check'], 'biome check --error-on-warnings .')
  assert.equal(pkg.scripts.lint, 'biome lint --error-on-warnings .')
  assert.match(pkg.scripts.check, /^npm run format:check && npm run lint && npm run typecheck && npm run build/)
})

test('Biome configuration extends repository style, enforces recommended lint, and excludes generated or vendored files', () => {
  assert.equal(biome.$schema, 'https://biomejs.dev/schemas/2.6.12/schema.json')
  assert.deepEqual(biome.vcs, { enabled: true, clientKind: 'git', useIgnoreFile: true })
  assert.equal(biome.formatter.enabled, true)
  assert.equal(biome.formatter.indentStyle, 'space')
  assert.equal(biome.formatter.indentWidth, 2)
  assert.equal(biome.formatter.lineWidth, 120)
  assert.equal(biome.formatter.lineEnding, 'lf')
  assert.equal(biome.formatter.trailingNewline, true)
  assert.equal(biome.formatter.useEditorconfig, true)
  assert.equal(biome.linter.enabled, true)
  assert.equal(biome.linter.rules.preset, 'recommended')
  assert.equal(biome.linter.rules.style.noDescendingSpecificity, 'off')
  assert.equal(biome.assist.enabled, true)
  assert.equal(biome.assist.actions.source.organizeImports, 'on')
  assert.equal(biome.javascript.formatter.quoteStyle, 'single')
  assert.equal(biome.javascript.formatter.semicolons, 'asNeeded')
  assert.equal(biome.javascript.formatter.trailingCommas, 'all')
  assert.equal(biome.javascript.formatter.arrowParentheses, 'asNeeded')
  assert.equal(biome.css.formatter.quoteStyle, 'single')
  for (const excluded of ['!!client.js', '!!lib', '!!package-lock.json', '!!.agents', '!!.tmp-*']) {
    assert.ok(biome.files.includes.includes(excluded), `${excluded} must stay outside formatting scope`)
  }
  assert.equal(biome.overrides.length, 1)
  assert.deepEqual(biome.overrides[0].includes, ['test/**'])
  assert.equal(biome.overrides[0].linter.rules.complexity.noAdjacentSpacesInRegex, 'off')
  assert.equal(biome.overrides[0].linter.rules.suspicious.noTemplateCurlyInString, 'off')
})

test('editor baseline standardizes UTF-8, LF, two spaces, and trailing whitespace without stripping Markdown hard breaks', () => {
  assert.equal(existsSync(path.join(root, '.editorconfig')), true)
  assert.match(editorConfig, /^root = true$/m)
  assert.match(editorConfig, /^charset = utf-8$/m)
  assert.match(editorConfig, /^end_of_line = lf$/m)
  assert.match(editorConfig, /^indent_style = space$/m)
  assert.match(editorConfig, /^indent_size = 2$/m)
  assert.match(editorConfig, /^insert_final_newline = true$/m)
  assert.match(editorConfig, /^trim_trailing_whitespace = true$/m)
  assert.match(editorConfig, /^\[(\*\.md)\]$[\s\S]*^trim_trailing_whitespace = false$/m)
  assert.equal(gitAttributes.trim(), '* text=auto eol=lf')
})

test('developer guide documents the formatting commands, exclusions, and intentional test fixture exceptions', () => {
  for (const command of ['npm run format', 'npm run format:check', 'npm run lint']) {
    assert.ok(developer.includes(command), command)
  }
  assert.match(developer, /Biome `2\.6\.12`/)
  assert.match(developer, /`client\.js` and `lib\/\*\.js` are excluded/)
  assert.match(developer, /`noAdjacentSpacesInRegex` and `noTemplateCurlyInString` are disabled only for `test\/\*\*`/)
  assert.match(developer, /`noDescendingSpecificity` is disabled/)
  assert.match(developer, /recommended lint rules are enforced as failures/)
})
