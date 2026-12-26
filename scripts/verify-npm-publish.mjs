import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export function sha512Integrity(buffer) {
  return `sha512-${createHash('sha512').update(buffer).digest('base64')}`
}

export function expectedTarballUrl(packageName, version) {
  const basename = packageName.includes('/') ? packageName.slice(packageName.lastIndexOf('/') + 1) : packageName
  return `https://registry.npmjs.org/${packageName}/-/${basename}-${version}.tgz`
}

export function expectedDistTag(version) {
  return version.includes('-') ? 'next' : 'latest'
}

export function verifyPublishedMetadata({ packageName, version, tarball, metadata, distTags }) {
  const expectedIntegrity = sha512Integrity(tarball)
  const expectedTarball = expectedTarballUrl(packageName, version)
  const expectedTag = expectedDistTag(version)
  const errors = []
  if (metadata?.version !== version) {
    errors.push(`version: expected ${version}, received ${String(metadata?.version)}`)
  }
  if (metadata?.['dist.integrity'] !== expectedIntegrity) {
    errors.push(`dist.integrity: expected ${expectedIntegrity}, received ${String(metadata?.['dist.integrity'])}`)
  }
  if (metadata?.['dist.tarball'] !== expectedTarball) {
    errors.push(`dist.tarball: expected ${expectedTarball}, received ${String(metadata?.['dist.tarball'])}`)
  }
  if (distTags?.[expectedTag] !== version) {
    errors.push(`dist-tag ${expectedTag}: expected ${version}, received ${String(distTags?.[expectedTag])}`)
  }
  return { ok: errors.length === 0, expectedTag, expectedIntegrity, expectedTarball, errors }
}

async function main(args) {
  const [tarballPath, packageName, version, metadataPath, tagsPath] = args
  if (!tarballPath || !packageName || !version || !metadataPath || !tagsPath) {
    console.error(
      'Usage: node scripts/verify-npm-publish.mjs <tarball> <package> <version> <metadata-json> <dist-tags-json>',
    )
    process.exitCode = 2
    return
  }
  let tarball
  let metadata
  let distTags
  try {
    tarball = await readFile(tarballPath)
    metadata = JSON.parse(await readFile(metadataPath, 'utf8'))
    distTags = JSON.parse(await readFile(tagsPath, 'utf8'))
  } catch (error) {
    console.error(
      `Could not read published package evidence: ${error instanceof Error ? error.message : String(error)}`,
    )
    process.exitCode = 1
    return
  }
  const result = verifyPublishedMetadata({ packageName, version, tarball, metadata, distTags })
  if (!result.ok) {
    for (const error of result.errors) console.error(`Registry metadata mismatch: ${error}`)
    process.exitCode = 1
    return
  }
  console.log(
    `Verified ${packageName}@${version}: dist-tag ${result.expectedTag}, dist.integrity ${result.expectedIntegrity}, ${result.expectedTarball}`,
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2))
}
