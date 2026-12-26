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
  assert.equal(manifest.version, '0.4.1')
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
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-settings'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'))
})

test('every exported runtime path exists and package files include the complete runtime', () => {
  for (const relative of ['.', './client', './icon', './package.json']) {
    const target = manifest.exports[relative]
    assert.equal(typeof target, 'string', relative)
    assert.equal(existsSync(path.join(root, target)), true, `${relative} -> ${target}`)
  }
  assert.equal(manifest.exports['./icon'], './assets/icon.svg')
  assert.equal(manifest.exports['./locale/*.json'], './locale/*.json')
  for (const required of ['index.js', 'client.js', 'lib', 'cordis.patch.yml', 'locale/*.json', 'assets/icon.svg', 'LICENSE', 'README.md']) {
    assert.ok(manifest.files.includes(required), required)
  }
  for (const relative of ['index.js', 'client.js', 'cordis.patch.yml', 'assets/icon.svg', 'LICENSE', 'README.md', 'lib/host.js', 'lib/probe.js', 'lib/catalog.js', 'lib/discover.js', 'lib/http.js', 'lib/routes.js', 'lib/save.js', 'locale/zh.json', 'locale/en.json']) {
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
  assert.match(readme, /## License/)
  assert.match(readme, /\[MIT\]\(LICENSE\)/)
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
  assert.match(zh.meta.description, /可控制是否把模型点名嵌入各个可编辑提供商卡片内/)
  assert.match(zh.meta.description, /关闭内嵌后可在设置页的独立工作台中使用/)
  assert.match(zh.meta.description, /内嵌面板默认折叠或始终展开/)
  assert.match(en.meta.description, /whether embedded panels start collapsed or expanded/)
  assert.match(zh.meta.description, /可调整超时、重试等待、输出上限与并发数/)
  assert.match(zh.meta.description, /只对模型列表可在 DSH 设置中编辑的已保存且可路由提供商/)
  assert.match(zh.meta.description, /只自动勾选真实可用模型，其余全部取消/)
  assert.match(zh.meta.description, /刷新该提供商的完整模型目录/)
  assert.match(zh.meta.description, /WorkBuddy.*仍由各自的插件管理/)
  assert.match(zh.meta.description, /仅点击“保存到提供商”才会更新其模型列表/)
  assert.match(zh.meta.description, /计费|费用/)
  assert.match(en.meta.description, /Model Rollcall settings page under Settings → Model Rollcall/)
  assert.match(en.meta.description, /embedded inside each editable provider card or used as a standalone workbench/)
  assert.match(en.meta.description, /edit timeout, retry delay, output-cap, and concurrency options/)
  assert.match(en.meta.description, /only saved, routable providers whose model lists are editable in DSH settings/i)
  assert.match(en.meta.description, /only truly available models remain checked and every other model is unchecked/)
  assert.match(en.meta.description, /Refresh models uses DSH model discovery to retrieve the provider's complete catalog/)
  assert.match(en.meta.description, /WorkBuddy.*remain managed by those plugins/)
  assert.match(en.meta.description, /Only Save to provider updates the selected provider's model list/)
  assert.match(en.meta.description, /charges/)
  assert.match(zh.meta.description, /ROLLCALL_OK.*首字延迟.*总耗时/)
  assert.match(en.meta.description, /ROLLCALL_OK.*first-token and total latency/)
})

test('icon is a small self-contained original SVG sized for plugin rows', () => {
  const icon = 'assets/icon.svg'
  assert.equal(existsSync(path.join(root, 'icon.svg')), false, 'the icon lives only in assets')
  const bytes = statSync(path.join(root, icon)).size
  assert.ok(bytes > 200 && bytes <= 256 * 1024, `icon size ${bytes}`)
  const svg = read(icon)
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="36" height="36" viewBox="0 0 36 36"/)
  for (const forbidden of ['<script', '<style', '<image', '<foreignObject', '<text', 'onload=', 'javascript:', 'href=']) {
    assert.equal(svg.includes(forbidden), false, forbidden)
  }
})

test('icon uses a minimal pure black-and-white checkmark badge', () => {
  const svg = read('assets/icon.svg').trimEnd()
  assert.equal(svg, [
    '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36" fill="none">',
    '  <rect x="1.75" y="1.75" width="32.5" height="32.5" rx="8.25" fill="#000000" stroke="#FFFFFF" stroke-width="1.5"/>',
    '  <path d="M11 18.5 15.5 23 25.5 13" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
    '</svg>',
  ].join('\n'))
  assert.deepEqual([...svg.matchAll(/#[0-9a-f]{3,8}\b/gi)].map(match => match[0].toUpperCase()), ['#000000', '#FFFFFF', '#FFFFFF'])
  assert.equal(svg.includes('stroke="#FFFFFF"'), true, 'white keyline and check keep the black badge legible on dark surfaces')
  for (const forbidden of ['<defs', '<linearGradient', '<radialGradient', '<filter', 'opacity=', 'fill="url', 'stroke="url', 'currentColor', 'rgb(', 'hsl(']) {
    assert.equal(svg.includes(forbidden), false, forbidden)
  }
  assert.equal((svg.match(/<path /g) ?? []).length, 1)
  assert.equal(svg.includes('stroke-linecap="round"'), true)
  assert.equal(svg.includes('stroke-linejoin="round"'), true)
})

test('user READMEs describe panel placement, saved-provider boundary, and costs without developer content', () => {
  const readme = read('README.md')
  const zh = read('README-zh-CN.md')
  const developer = read('CODE_OF_CONDUCT.md')
  assert.match(readme, /## Usage/)
  assert.match(readme, /Settings → Models/)
  assert.match(readme, /inside that provider's card/)
  assert.match(readme, /Unsaved add-provider drafts show no entry or panel/)
  assert.match(readme, /\*\*Collapse embedded panels by default\*\* is enabled by default/)
  assert.match(readme, /the full panel is not mounted and its model catalog is not requested until you expand it/)
  assert.match(readme, /Collapsing unmounts it, cancels any check in progress, and discards unsaved selections and results/)
  assert.match(readme, /only shrinks the footprint on each configured card to a one-line title and \*\*Expand\*\* button/)
  assert.match(readme, /\| `collapseInProviderCards` \| `true` \| Boolean \|/)
  assert.match(readme, /`true` starts each embedded panel collapsed behind a one-line entry that mounts the panel only when expanded/)
  assert.match(readme, /`false` keeps embedded panels fully expanded\. Applies only while embedding is enabled/)
  assert.match(readme, /### Plugin settings and standalone mode/)
  assert.match(readme, /Integrate into provider surfaces\*\* is enabled by default/)
  assert.match(readme, /\*\*Standalone workbench\*\*/)
  assert.match(readme, /embedded registrations are disposed and no plugin panel is mounted in provider cards/)
  assert.match(readme, /Saved parameter changes apply to later checks/)
  assert.match(readme, /Current DSH `0\.4\.0-alpha\.2` limitation/)
  assert.match(readme, /not only after \*\*Edit\*\* opens the provider editor/)
  assert.match(readme, /neither guesses from host DOM\/CSS nor claims that editing-only gating is already active/)
  assert.match(readme, /\| `embedInProviderCards` \| `true` \| Boolean \|/)
  assert.match(readme, /`false` disposes the embedded registrations and enables the standalone workbench/)
  assert.match(readme, /saved, currently routable provider/)
  assert.match(readme, /The plugin is developed against `0\.4\.0-alpha\.2`/)
  assert.match(zh, /插件面向 `0\.4\.0-alpha\.2` 开发/)
  assert.match(zh, /当前 DSH `0\.4\.0-alpha\.2` 的限制/)
  assert.match(readme, /30 seconds/)
  assert.match(readme, /16 tokens/)
  assert.match(readme, /may incur charges/)
  assert.match(readme, /Checks are read-only\. Only clicking \*\*Save to provider\*\* updates/)
  assert.match(readme, /### Refreshing the complete catalog/)
  assert.match(readme, /### Saving to a provider/)
  assert.match(readme, /only \*\*Available\*\* models remain checked/)
  assert.match(readme, /A normal finish, cancellation, and a provider-wide stop all apply the same rule/)
  assert.match(readme, /completed available models stay checked, while every other model is unchecked/)
  assert.match(readme, /Editing the selection afterward keeps result badges visible/)
  assert.match(readme, /At least one model must be checked to save/)
  assert.match(readme, /A truly empty selection cannot be saved/)
  assert.match(readme, /pi-ai, `models: \[\]` means inheriting the installed built-in catalog/)
  assert.match(readme, /Saving is always an explicit separate click and never depends on the run finishing/)
  assert.match(readme, /uses DSH model discovery to request the provider's complete advertised catalog/)
  assert.match(readme, /Refreshing never saves or mutates settings/)
  assert.match(readme, /checked IDs that still exist are preserved and newly restored models start unchecked/)
  assert.match(readme, /browser never sends or receives API keys for this action/)
  assert.match(zh, /检测本身只读。只有点击 \*\*保存到提供商\*\* 才会/)
  assert.match(zh, /都会在自己的卡片内部显示一行 \*\*模型点名\*\* 入口/)
  assert.match(zh, /尚未保存的添加提供商草稿不显示任何入口或面板/)
  assert.match(zh, /\*\*内嵌面板默认折叠\*\* 默认开启/)
  assert.match(zh, /不挂载完整面板，也不读取该面板的模型目录/)
  assert.match(zh, /收起即卸载面板，进行中的检测会被取消，未保存的勾选与结果会被清除/)
  assert.match(zh, /默认折叠只能把每张已配置卡片上的占位缩成一行标题与 \*\*展开\*\* 按钮/)
  assert.match(zh, /\| `collapseInProviderCards` \| `true` \| 布尔值 \|/)
  assert.match(zh, /`true` 内嵌面板默认折叠为一行入口，展开时才挂载/)
  assert.match(zh, /`false` 内嵌面板始终完整展开。仅在启用内嵌模式时生效/)
  assert.match(zh, /### 插件设置与独立模式/)
  assert.match(zh, /嵌入提供商界面\*\* 默认开启/)
  assert.match(zh, /\*\*独立工作台\*\*/)
  assert.match(zh, /插件注销内嵌扩展，提供商卡片不再挂载模型点名面板/)
  assert.match(zh, /保存后的参数变化作用于后续检测/)
  assert.match(zh, /并不仅是在点击 \*\*编辑\*\* 打开提供商编辑表单之后/)
  assert.match(zh, /既不通过猜测宿主 DOM\/CSS 来实现，也不宣称编辑态门控已经生效/)
  assert.match(zh, /\| `embedInProviderCards` \| `true` \| 布尔值 \|/)
  assert.match(zh, /`false` 注销内嵌扩展，并在插件设置页启用独立工作台/)
  assert.match(zh, /### 刷新完整模型目录/)
  assert.match(zh, /### 保存到提供商/)
  assert.match(zh, /只有 \*\*可用\*\* 模型保持勾选/)
  assert.match(zh, /每次检测结束时，勾选状态都会按真实结果统一回写/)
  assert.match(zh, /用户取消检测或提供商级错误中止整批都采用同一规则/)
  assert.match(zh, /只要至少勾选一个模型即可保存/)
  assert.match(zh, /之后修改勾选仍会保留结果徽章/)
  assert.match(zh, /真正的空选择无法保存/)
  assert.match(zh, /`models: \[\]` 表示继承已安装的内置模型目录/)
  assert.match(zh, /保存始终需要单独明确点击，不以整轮检测完成为前提/)
  assert.match(zh, /通过 DSH 重新取得该提供商的完整模型目录/)
  assert.match(zh, /重新恢复的模型默认不勾选/)
  assert.match(zh, /刷新只读，不保存也不修改设置/)
  assert.match(zh, /浏览器不会为该操作发送或接收 API Key/)
  assert.match(readme, /ROLLCALL_OK/)
  assert.match(readme, /First-token latency/)
  assert.match(readme, /Total latency/)
  assert.equal(readme.includes('Reply with OK.'), false)
  assert.match(zh, /ROLLCALL_OK/)
  assert.match(zh, /首字延迟/)
  assert.match(zh, /总耗时/)
  assert.equal(zh.includes('Reply with OK.'), false)
  assert.match(zh, /## 使用方法/)
  assert.match(zh, /设置 → 模型/)
  assert.match(zh, /已保存且当前可路由/)
  assert.match(zh, /30 秒/)
  assert.match(zh, /16 token/)
  assert.match(zh, /可能计费/)
  for (const [name, content] of [['README.md', readme], ['README-zh-CN.md', zh]]) {
    assert.equal(content.includes('CODE_OF_CONDUCT'), false, `${name} must not link developer policy because GitHub surfaces it automatically`)
    assert.equal(content.includes('.github/workflows'), false, `${name} must stay user-facing`)
    assert.equal(/npm test|npm run|npm ci|TypeScript|esbuild|NPM_TOKEN|workflow_dispatch/.test(content), false, `${name} must not contain developer workflow details`)
    assert.match(content, /SHA256SUMS\.txt/, `${name} keeps the user-facing checksum instruction`)
  }
  assert.match(developer, /# Code of Conduct and Developer Guide/)
  for (const topic of [/## Code of Conduct/, /## Runtime and Tooling/, /## Local Development/, /## Continuous Integration/, /## Release Process/, /npm test/, /npm ci --ignore-scripts/, /strict/, /src\/discover\.ts/, /settings\.models\.provider-card/, /POST \/dsh-model-rollcall\/refresh/, /Every terminal check outcome/, /configForms/, /embedInProviderCards/, /collapseInProviderCards/, /issue #14/, /host DOM classes/, /volatileForm/, /\.volatile\(\)/, /readConfig\(\)/, /configure\(\{ auto: false \}/]) {
    assert.match(developer, topic)
  }
})

test('README badges sit directly below the language switcher and reflect live project facts', () => {
  const readme = read('README.md').replace(/\r\n/g, '\n')
  const zh = read('README-zh-CN.md').replace(/\r\n/g, '\n')
  const lines = readme.split('\n')
  assert.equal(lines[0], '<img src="assets/icon.svg" alt="logo" align="right" width="100" height="100">', 'the decorated icon floats to the right of the README heading')
  assert.equal(lines[1], '')
  assert.equal(lines[2], '# dsh-model-rollcall')
  assert.equal(lines[3], '')
  assert.equal(lines[4], 'English | [Simplified Chinese](README-zh-CN.md)')
  assert.equal(lines[5], '')
  const badges = lines[6]
  const expected = [
    '[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)',
    '[![npm](https://img.shields.io/npm/v/dsh-model-rollcall?color=4D6BFE&label=npm&style=flat-square)](https://www.npmjs.com/package/dsh-model-rollcall)',
    '[![release](https://img.shields.io/github/v/release/ljxme/dsh-model-rollcall?label=release&color=4D6BFE&style=flat-square)](https://github.com/ljxme/dsh-model-rollcall/releases)',
    '[![license: MIT](https://img.shields.io/github/license/ljxme/dsh-model-rollcall?color=2DA44E&style=flat-square)](LICENSE)',
    '[![DSH 0.4.0-alpha.1 to 0.5.0](https://img.shields.io/badge/DSH-0.4.0--alpha.1%20to%200.5.0-4D6BFE?style=flat-square)](package.json)',
  ]
  assert.equal(badges, expected.join(' '))
  assert.equal(zh.split('\n')[4], badges, 'both languages share the same factual badge row')
  const badgeImages = [...badges.matchAll(/!\[[^\]]*\]\((https:\/\/img\.shields\.io\/[^)]+)\)/g)].map(match => match[1])
  assert.equal(badgeImages.length, 5)
  for (const url of badgeImages) {
    assert.match(url, /[?&]style=flat-square(?:&|$)/, `badge must match the flat-square style: ${url}`)
  }
  assert.equal(readme.includes('github.com/ljxme/dsh-model-rollcall/actions/workflows'), false, 'workflow status belongs to developer documentation, not the user README')
  assert.equal(lines[7], '')
  assert.equal(readme.trimEnd().endsWith(')](https://github.com/deepseek-ai/deepseek-harness)'), false, 'the attribution badge must not be repeated at the bottom')
  assert.equal((readme.match(/powered_by-dsh/g) ?? []).length, 1)
  assert.equal(manifest.license, 'MIT', 'license badge must stay aligned with package metadata')
  assert.equal(manifest.engines.dsh, '>=0.4.0-alpha.1 <=0.5.0', 'DSH badge must stay aligned with engines.dsh')
  assert.match(readme, /- DSH `>=0\.4\.0-alpha\.1 <=0\.5\.0`\. The plugin is developed against `0\.4\.0-alpha\.2`/)
  assert.match(zh, /- DSH `>=0\.4\.0-alpha\.1 <=0\.5\.0`。插件面向 `0\.4\.0-alpha\.2` 开发/)
})

test('English README stays English while Chinese README is localized and cross-links both ways', () => {
  const readme = read('README.md').replace(/\r\n/g, '\n')
  const zh = read('README-zh-CN.md').replace(/\r\n/g, '\n')
  assert.equal(/[\u3400-\u9fff]/.test(readme), false, 'the primary README must contain no Chinese text')
  assert.match(zh, /^# dsh-model-rollcall（模型点名）\n\n\[English\]\(README\.md\) \| 简体中文/m)
  assert.match(zh, /模型点名是 DeepSeek Harness/)
  assert.match(zh, /## 安装/)
  assert.match(zh, /## 配置/)
  assert.match(zh, /## 许可证/)
  assert.equal(/[\u4e00-\u9fff]/.test(readme), false)
})
