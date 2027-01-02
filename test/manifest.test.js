import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = relative => readFileSync(path.join(root, relative), 'utf8')
const manifest = JSON.parse(read('package.json'))

test('manifest declares a public npm-publishable DSH bundle with locked build tooling and official schema runtime', () => {
  assert.equal(manifest.name, 'dsh-model-rollcall')
  assert.equal(manifest.version, '0.7.1')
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
  for (const required of [
    'index.js',
    'client.js',
    'lib',
    'cordis.patch.yml',
    'locale/*.json',
    'assets/icon.svg',
    'LICENSE',
    'README.md',
  ]) {
    assert.ok(manifest.files.includes(required), required)
  }
  for (const relative of [
    'index.js',
    'client.js',
    'cordis.patch.yml',
    'assets/icon.svg',
    'LICENSE',
    'README.md',
    'lib/host.js',
    'lib/probe.js',
    'lib/catalog.js',
    'lib/discover.js',
    'lib/http.js',
    'lib/routes.js',
    'lib/save.js',
    'locale/zh.json',
    'locale/en.json',
  ]) {
    assert.equal(existsSync(path.join(root, relative)), true, relative)
  }
})

test('project is MIT licensed with the standard unmodified permission and warranty text', () => {
  assert.equal(manifest.license, 'MIT')
  assert.ok(manifest.files.includes('LICENSE'))
  const license = read('LICENSE').replace(/\r\n/g, '\n')
  assert.equal(
    license,
    [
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
    ].join('\n'),
  )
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
  for (const [locale, meta] of [
    ['zh', zh.meta],
    ['en', en.meta],
  ]) {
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
  assert.match(
    en.meta.description,
    /Refresh models uses DSH model discovery to retrieve the provider's complete catalog/,
  )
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
  for (const forbidden of [
    '<script',
    '<style',
    '<image',
    '<foreignObject',
    '<text',
    'onload=',
    'javascript:',
    'href=',
  ]) {
    assert.equal(svg.includes(forbidden), false, forbidden)
  }
})

test('icon uses a minimal pure black-and-white checkmark badge', () => {
  const svg = read('assets/icon.svg').trimEnd()
  assert.equal(
    svg,
    [
      '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36" fill="none">',
      '  <rect x="1.75" y="1.75" width="32.5" height="32.5" rx="8.25" fill="#000000" stroke="#FFFFFF" stroke-width="1.5"/>',
      '  <path d="M11 18.5 15.5 23 25.5 13" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
      '</svg>',
    ].join('\n'),
  )
  assert.deepEqual(
    [...svg.matchAll(/#[0-9a-f]{3,8}\b/gi)].map(match => match[0].toUpperCase()),
    ['#000000', '#FFFFFF', '#FFFFFF'],
  )
  assert.equal(
    svg.includes('stroke="#FFFFFF"'),
    true,
    'white keyline and check keep the black badge legible on dark surfaces',
  )
  for (const forbidden of [
    '<defs',
    '<linearGradient',
    '<radialGradient',
    '<filter',
    'opacity=',
    'fill="url',
    'stroke="url',
    'currentColor',
    'rgb(',
    'hsl(',
  ]) {
    assert.equal(svg.includes(forbidden), false, forbidden)
  }
  assert.equal((svg.match(/<path /g) ?? []).length, 1)
  assert.equal(svg.includes('stroke-linecap="round"'), true)
  assert.equal(svg.includes('stroke-linejoin="round"'), true)
})

test('user READMEs stay concise while covering usage, costs, safety, and settings', () => {
  const readme = read('README.md')
  const zh = read('README-zh-CN.md')
  const developer = read('CODE_OF_CONDUCT.md')
  for (const heading of [
    '## Requirements',
    '## Installation',
    '## Usage',
    '### Settings',
    '### Result statuses',
    '### Good to know',
    '## Configuration',
    '## License',
  ]) {
    assert.ok(readme.includes(heading), heading)
  }
  for (const heading of [
    '## 环境要求',
    '## 安装',
    '## 使用方法',
    '### 设置',
    '### 结果状态',
    '### 注意事项',
    '## 配置',
    '## 许可证',
  ]) {
    assert.ok(zh.includes(heading), heading)
  }
  assert.match(readme, /Model Rollcall checks whether your configured models actually respond/)
  assert.match(readme, /saved, currently routable providers whose model lists are editable in DSH settings/)
  assert.match(readme, /WorkBuddy stay with their own provider plugins or accounts/)
  assert.match(readme, /\*\*Settings → Model Rollcall\*\*/)
  assert.match(readme, /entry in the Settings navigation uses the plugin's `assets\/icon\.svg` artwork/)
  assert.match(zh, /设置在导航中的入口使用插件自带的 `assets\/icon\.svg` 图标/)
  assert.match(readme, /one-line \*\*Model Rollcall\*\* entry in its card/)
  assert.match(readme, /Click \*\*Expand\*\* to show the panel and load its catalog/)
  assert.match(readme, /\*\*Collapse\*\* hides it, cancels any check in progress, and discards unsaved results/)
  assert.match(readme, /Unsaved add-provider drafts show no entry/)
  assert.match(readme, /turn off \*\*Integrate into provider surfaces\*\*.*standalone workbench/)
  assert.match(readme, /extra embedded entries fail to load, the page shows an error with retry/)
  assert.match(readme, /Invalid drafts are never saved/)
  assert.match(readme, /Saving numeric changes while the standalone workbench is active restarts it/)
  assert.match(readme, /DSH `0\.4\.0-alpha\.2` note/)
  assert.match(readme, /not only after \*\*Edit\*\* opens a provider editor/)
  assert.match(readme, /does not inspect page internals to guess editor state/)
  assert.match(readme, /only \*\*Available\*\* models stay checked/)
  assert.match(readme, /result badges remain/)
  assert.match(readme, /At least one model must be checked/)
  assert.match(readme, /removing unchecked models/)
  assert.match(readme, /pi-ai, `models: \[\]` means inheriting built-in models/)
  assert.match(readme, /\*\*Refresh models\*\* fetches the full catalog through DSH model discovery/)
  assert.match(readme, /failures leave the list and results as they were and show an error/)
  assert.match(readme, /\*\*Real requests may cost money\.\*\*/)
  assert.match(readme, /30-second timeout per attempt/)
  assert.match(readme, /16 output tokens/)
  assert.match(readme, /retry once after 750 ms/)
  assert.match(readme, /exact, case-sensitive `ROLLCALL_OK`/)
  assert.match(readme, /first-token latency/)
  assert.match(readme, /Total latency/)
  assert.match(readme, /Provider-wide failures stop the batch/)
  assert.match(readme, /HTTP 403/)
  assert.match(readme, /Checks and refresh are read-only; only Save writes/)
  assert.match(readme, /setting conflicts are reported/)
  assert.match(readme, /A save already in progress still completes if you collapse or leave the panel/)
  assert.match(readme, /does not read API keys from DSH config/)
  assert.match(readme, /Browser refresh requests never send or receive API keys/)
  assert.match(readme, /common credential patterns are redacted/)
  for (const row of [
    '| `timeoutMs` | `30000` | Integer `1000-600000` |',
    '| `retryDelayMs` | `750` | Integer `0-60000` |',
    '| `maxTokens` | `16` | Integer `1-4096` |',
    '| `concurrency` | `3` | Integer `1-16` |',
    '| `embedInProviderCards` | `true` | Boolean |',
    '| `collapseInProviderCards` | `true` | Boolean |',
  ]) {
    assert.ok(readme.includes(row), row)
  }
  assert.match(zh, /模型点名是 DeepSeek Harness/)
  assert.match(zh, /模型列表可在 DSH 设置中编辑的提供商/)
  assert.match(zh, /WorkBuddy/)
  assert.match(zh, /未保存的添加提供商草稿不会显示入口/)
  assert.match(zh, /点 \*\*收起\*\* 会卸载面板、取消进行中的检测并丢弃未保存的结果/)
  assert.match(zh, /\*\*嵌入提供商界面\*\*（默认开启）/)
  assert.match(zh, /独立工作台/)
  assert.match(zh, /若额外嵌入入口加载失败，设置页会显示错误并提供重试/)
  assert.match(zh, /非法草稿不会被保存/)
  assert.match(zh, /独立工作台正在显示时，保存数值参数变更会重启工作台/)
  assert.match(zh, /DSH `0\.4\.0-alpha\.2` 说明/)
  assert.match(zh, /无论是否点 \*\*编辑\*\* 打开提供商表单/)
  assert.match(zh, /不会通过检查页面内部结构来猜测编辑状态/)
  assert.match(zh, /只有 \*\*可用\*\* 的模型保持勾选/)
  assert.match(zh, /结果徽章仍会保留/)
  assert.match(zh, /至少勾选一个模型后才能保存/)
  assert.match(zh, /未勾选的模型会被移除/)
  assert.match(zh, /对 pi-ai 来说，`models: \[\]` 表示继承内置模型/)
  assert.match(zh, /保存后，面板只显示保留下来的模型/)
  assert.match(zh, /通过 DSH 模型发现获取完整目录/)
  assert.match(zh, /刷新失败时保留现有列表和结果并显示错误/)
  assert.match(zh, /会发真实请求，可能产生费用/)
  assert.match(zh, /30 秒/)
  assert.match(zh, /16 token/)
  assert.match(zh, /750 ms/)
  assert.match(zh, /区分大小写地等于 `ROLLCALL_OK`/)
  assert.match(zh, /首字延迟/)
  assert.match(zh, /总耗时/)
  assert.match(zh, /单次检测的观测值/)
  assert.match(zh, /提供商级错误会中止整批/)
  assert.match(zh, /HTTP 403/)
  assert.match(zh, /检测和刷新只读，只有保存会写入/)
  assert.match(zh, /并发设置冲突会明确报告/)
  assert.match(zh, /保存请求开始后，收起或离开面板不会取消保存/)
  assert.match(zh, /不从 DSH 配置读取 API Key/)
  assert.match(zh, /浏览器发起的刷新请求不会发送或接收 API Key/)
  assert.match(zh, /常见凭据格式脱敏/)
  for (const row of [
    '| `timeoutMs` | `30000` | 整数 `1000-600000` |',
    '| `retryDelayMs` | `750` | 整数 `0-60000` |',
    '| `maxTokens` | `16` | 整数 `1-4096` |',
    '| `concurrency` | `3` | 整数 `1-16` |',
    '| `embedInProviderCards` | `true` | 布尔值 |',
    '| `collapseInProviderCards` | `true` | 布尔值 |',
  ]) {
    assert.ok(zh.includes(row), row)
  }
  assert.match(
    readme,
    /≤ 1000 ms is green \*\*fast\*\*, 1001–3000 ms is amber \*\*medium\*\*, and > 3000 ms is red \*\*slow\*\*/,
  )
  assert.match(readme, /First-token and total latency are colored independently using the same thresholds/)
  assert.match(zh, /≤ 1000 ms 为绿色的 \*\*快\*\*，1001–3000 ms 为黄色的 \*\*一般\*\*，> 3000 ms 为红色的 \*\*偏慢\*\*/)
  assert.match(zh, /首字延迟和总耗时分别按同一组阈值着色并附文字档位/)
  assert.match(readme, /ROLLCALL_OK/)
  assert.equal(readme.includes('Reply with OK.'), false)
  assert.equal(zh.includes('Reply with OK.'), false)
  assert.ok(readme.trim().split(/\s+/).length <= 1600, 'English README stays concise')
  assert.ok(zh.replace(/\s/g, '').length <= 5200, 'Chinese README stays concise')
  for (const [name, content] of [
    ['README.md', readme],
    ['README-zh-CN.md', zh],
  ]) {
    assert.equal(
      content.includes('CODE_OF_CONDUCT'),
      false,
      `${name} must not link developer policy because GitHub surfaces it automatically`,
    )
    assert.equal(content.includes('.github/workflows'), false, `${name} must stay user-facing`)
    assert.equal(
      /npm test|npm run|npm ci|TypeScript|esbuild|NPM_TOKEN|workflow_dispatch/.test(content),
      false,
      `${name} must not contain developer workflow details`,
    )
    assert.match(content, /SHA256SUMS\.txt/, `${name} keeps the user-facing checksum instruction`)
  }
  assert.match(developer, /# Code of Conduct and Developer Guide/)
  for (const topic of [
    /## Code of Conduct/,
    /## Runtime and Tooling/,
    /## Local Development/,
    /## Continuous Integration/,
    /## Release Process/,
    /npm test/,
    /npm ci --ignore-scripts/,
    /strict/,
    /src\/discover\.ts/,
    /settings\.models\.provider-card/,
    /POST \/dsh-model-rollcall\/refresh/,
    /Every terminal check outcome/,
    /configForms/,
    /embedInProviderCards/,
    /collapseInProviderCards/,
    /issue #14/,
    /host DOM classes/,
    /volatileForm/,
    /\.volatile\(\)/,
    /readConfig\(\)/,
    /configure\(\{ auto: false \}/,
  ]) {
    assert.match(developer, topic)
  }
})

test('README badges sit directly below the language switcher and reflect live project facts', () => {
  const readme = read('README.md').replace(/\r\n/g, '\n')
  const zh = read('README-zh-CN.md').replace(/\r\n/g, '\n')
  const lines = readme.split('\n')
  assert.equal(
    lines[0],
    '<img src="assets/icon.svg" alt="logo" align="right" width="100" height="100">',
    'the decorated icon floats to the right of the README heading',
  )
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
  assert.equal(
    readme.includes('github.com/ljxme/dsh-model-rollcall/actions/workflows'),
    false,
    'workflow status belongs to developer documentation, not the user README',
  )
  assert.equal(lines[7], '')
  assert.equal(
    readme.trimEnd().endsWith(')](https://github.com/deepseek-ai/deepseek-harness)'),
    false,
    'the attribution badge must not be repeated at the bottom',
  )
  assert.equal((readme.match(/powered_by-dsh/g) ?? []).length, 1)
  assert.equal(manifest.license, 'MIT', 'license badge must stay aligned with package metadata')
  assert.equal(manifest.engines.dsh, '>=0.4.0-alpha.1 <=0.5.0', 'DSH badge must stay aligned with engines.dsh')
  assert.match(readme, /- DSH `>=0\.4\.0-alpha\.1 <=0\.5\.0`\. Developed against `0\.4\.1-alpha\.2`/)
  assert.match(zh, /- DSH `>=0\.4\.0-alpha\.1 <=0\.5\.0`。面向 `0\.4\.1-alpha\.2` 开发/)
  assert.match(readme, /no source changes, no live interface check/)
  assert.match(zh, /无需改源码，也不是实机界面验收/)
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
