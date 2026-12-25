import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = relative => readFileSync(path.join(root, relative), 'utf8')
const manifest = JSON.parse(read('package.json'))

test('manifest declares a public npm-publishable DSH bundle with locked build tooling and official schema runtime', () => {
  assert.equal(manifest.name, 'dsh-model-rollcall')
  assert.equal(manifest.version, '0.1.3')
  assert.equal(Object.hasOwn(manifest, 'private'), false, 'private: true would block npm publish')
  assert.equal(manifest.license, 'MIT')
  assert.equal(manifest.type, 'module')
  assert.equal(manifest.author, 'ljxme')
  assert.equal(manifest.homepage, 'https://github.com/ljxme/dsh-model-rollcall#readme')
  assert.deepEqual(manifest.bugs, { url: 'https://github.com/ljxme/dsh-model-rollcall/issues' })
  assert.deepEqual(manifest.repository, { type: 'git', url: 'git+https://github.com/ljxme/dsh-model-rollcall.git' })
  assert.deepEqual(manifest.publishConfig, { access: 'public', registry: 'https://registry.npmjs.org/' })
  assert.equal(manifest.engines.dsh, '>=0.4.0-alpha.1 <=0.5.0')
  assert.deepEqual(manifest.dependencies, { '@deepseek-ai/schemastery': '~3.20.1' })
  for (const tool of ['typescript', 'esbuild', '@types/node', '@types/react']) {
    assert.equal(typeof manifest.devDependencies[tool], 'string', tool)
  }
  for (const script of ['build', 'typecheck', 'check', 'pretest', 'test', 'prepack']) {
    assert.equal(typeof manifest.scripts[script], 'string', script)
  }
  assert.match(manifest.scripts.check, /npm run typecheck && npm run build/)
  assert.equal(existsSync(path.join(root, 'package-lock.json')), true, 'lockfile makes CI installs reproducible')
  assert.equal(existsSync(path.join(root, 'tsconfig.json')), true)
  assert.equal(existsSync(path.join(root, 'scripts/build.mjs')), true)
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.equal(manifest.dsh.client.immediately, true)
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-settings-models'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'))
})

test('every exported runtime path exists and package files include the complete runtime', () => {
  for (const relative of ['.', './client', './icon', './package.json']) {
    const target = manifest.exports[relative]
    assert.equal(typeof target, 'string', relative)
    assert.equal(existsSync(path.join(root, target)), true, `${relative} -> ${target}`)
  }
  assert.equal(manifest.exports['./locale/*.json'], './locale/*.json')
  for (const required of ['index.js', 'client.js', 'lib', 'cordis.patch.yml', 'locale/*.json', 'icon.svg', 'LICENSE', 'README.md']) {
    assert.ok(manifest.files.includes(required), required)
  }
  for (const relative of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'LICENSE', 'README.md', 'lib/host.js', 'lib/probe.js', 'lib/catalog.js', 'lib/http.js', 'lib/routes.js', 'locale/zh.json', 'locale/en.json']) {
    assert.equal(existsSync(path.join(root, relative)), true, relative)
  }
})

test('project is MIT licensed with the standard unmodified permission and warranty text', () => {
  assert.equal(manifest.license, 'MIT')
  assert.ok(manifest.files.includes('LICENSE'))
  const license = read('LICENSE').replace(/\r\n/g, '\n')
  assert.equal(license, [
    'MIT License',
    '',
    'Copyright (c) 2026 ljxme',
    '',
    'Permission is hereby granted, free of charge, to any person obtaining a copy',
    'of this software and associated documentation files (the "Software"), to deal',
    'in the Software without restriction, including without limitation the rights',
    'to use, copy, modify, merge, publish, distribute, sublicense, and/or sell',
    'copies of the Software, and to permit persons to whom the Software is',
    'furnished to do so, subject to the following conditions:',
    '',
    'The above copyright notice and this permission notice shall be included in all',
    'copies or substantial portions of the Software.',
    '',
    'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR',
    'IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,',
    'FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE',
    'AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER',
    'LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,',
    'OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE',
    'SOFTWARE.',
    '',
  ].join('\n'))
  const readme = read('README.md')
  assert.match(readme, /## 许可证/)
  assert.match(readme, /\[MIT License\]\(LICENSE\)/)
})

test('bundle patch inserts exactly the named plugin row', () => {
  const patch = read('cordis.patch.yml')
  assert.match(patch, /^- insert:/m)
  assert.match(patch, /^\s+- id: dsh-model-rollcall$/m)
  assert.match(patch, /^\s+name: dsh-model-rollcall$/m)
})

test('display metadata is localized, plain text, and includes usage, cost, and placement limits', () => {
  const zh = JSON.parse(read('locale/zh.json'))
  const en = JSON.parse(read('locale/en.json'))
  assert.equal(zh.meta.title, '模型点名')
  assert.equal(en.meta.title, 'Model Rollcall')
  assert.equal(zh.meta.detail, undefined)
  assert.equal(en.meta.detail, undefined)
  for (const [locale, meta] of [['zh', zh.meta], ['en', en.meta]]) {
    assert.ok(meta.description.length > 100, locale)
    assert.equal(/https?:\/\//.test(meta.description), false, locale)
    assert.equal(/[<>]/.test(meta.description), false, locale)
  }
  assert.match(zh.meta.description, /设置 → 模型/)
  assert.match(zh.meta.description, /不会修改/)
  assert.match(zh.meta.description, /计费|费用/)
  assert.match(en.meta.description, /Settings → Models/)
  assert.match(en.meta.description, /never edits/)
  assert.match(en.meta.description, /charges/)
})

test('icon is a small self-contained original SVG sized for plugin rows', () => {
  const bytes = statSync(path.join(root, 'icon.svg')).size
  assert.ok(bytes > 200 && bytes <= 256 * 1024, `icon size ${bytes}`)
  const svg = read('icon.svg')
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="36" height="36" viewBox="0 0 36 36"/)
  for (const forbidden of ['<script', '<style', '<image', '<foreignObject', '<text', 'onload=', 'javascript:', 'href=']) {
    assert.equal(svg.includes(forbidden), false, forbidden)
  }
  assert.match(svg, /<rect x="3\.5" y="5\.5" width="29" height="24\.5" rx="7"/)
  assert.match(svg, /stroke-linecap="round"/)
})

test('README states the actual slot location and the saved-provider boundary', () => {
  const readme = read('README.md')
  assert.match(readme, /settings\.models\.footer/)
  assert.match(readme, /不在“获取可用模型”按钮旁边/)
  assert.match(readme, /已保存且当前可路由/)
  assert.match(readme, /30 秒/)
  assert.match(readme, /16 token/)
  assert.match(readme, /npm test/)
})

test('README badges sit on the line directly below the title and reflect live project facts', () => {
  const readme = read('README.md').replace(/\r\n/g, '\n')
  const lines = readme.split('\n')
  assert.equal(lines[0], '# dsh-model-rollcall · 模型点名')
  assert.equal(lines[1], '')
  const badges = lines[2]
  const expected = [
    '[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)',
    '[![release](https://img.shields.io/github/v/release/ljxme/dsh-model-rollcall?label=release&color=4D6BFE&style=flat-square)](https://github.com/ljxme/dsh-model-rollcall/releases)',
    '[![license: MIT](https://img.shields.io/github/license/ljxme/dsh-model-rollcall?color=2DA44E&style=flat-square)](LICENSE)',
    '[![Release workflow](https://img.shields.io/github/actions/workflow/status/ljxme/dsh-model-rollcall/release.yml?label=release%20workflow&style=flat-square)](https://github.com/ljxme/dsh-model-rollcall/actions/workflows/release.yml)',
    '[![DSH 0.4.0-alpha.1 to 0.5.0](https://img.shields.io/badge/DSH-0.4.0--alpha.1%20to%200.5.0-4D6BFE?style=flat-square)](package.json)',
  ]
  assert.equal(badges, expected.join(' '))
  const badgeImages = [...badges.matchAll(/!\[[^\]]*\]\((https:\/\/img\.shields\.io\/[^)]+)\)/g)].map(match => match[1])
  assert.equal(badgeImages.length, 5)
  for (const url of badgeImages) {
    assert.match(url, /[?&]style=flat-square(?:&|$)/, `badge must match the DSH flat-square style: ${url}`)
  }
  assert.equal(badges.includes('github.com/ljxme/dsh-model-rollcall/actions/workflows/release.yml/badge.svg'), false, 'native gradient Actions badge would not match the flat-square row')
  assert.equal(lines[3], '')
  assert.equal(readme.trimEnd().endsWith(')](https://github.com/deepseek-ai/deepseek-harness)'), false, 'the attribution badge must not be repeated at the bottom')
  assert.equal((readme.match(/powered_by-dsh/g) ?? []).length, 1)
  assert.equal(manifest.license, 'MIT', 'license badge must stay aligned with package metadata')
  assert.equal(manifest.engines.dsh, '>=0.4.0-alpha.1 <=0.5.0', 'DSH badge must stay aligned with engines.dsh')
  assert.match(readme, /> 兼容声明：DSH `>=0\.4\.0-alpha\.1 <=0\.5\.0`（含 `0\.5\.0`，不含 `0\.5\.1` 及之后）/)
})
