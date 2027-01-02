import * as React from 'react'
import { describeResultParts } from './result-description.js'
import type { ModelInfo, ProbeResult, Translate, UiStatus } from './types.js'

const h = React.createElement

const STATUS_LABEL_KEYS: Record<UiStatus, string> = {
  queued: 'statusQueued',
  running: 'statusRunning',
  available: 'statusAvailable',
  unavailable: 'statusUnavailable',
  inconclusive: 'statusInconclusive',
  mismatch: 'statusMismatch',
  skipped: 'statusSkipped',
  unselected: 'statusUnselected',
}

function StatusBadge({ status, t }: { status: UiStatus; t: Translate }) {
  return h(
    'span',
    { className: `dmr-badge dmr-tone--${status}` },
    h('span', { className: 'dmr-dot', 'aria-hidden': true }),
    t(STATUS_LABEL_KEYS[status] ?? 'statusQueued'),
  )
}

export interface ModelRowProps {
  model: ModelInfo
  checked: boolean
  outcome: ProbeResult | null
  disabled: boolean
  t: Translate
  onToggle(id: string): void
}

export function ModelRow({ model, checked, outcome, disabled, t, onToggle }: ModelRowProps) {
  const detailParts = outcome === null ? [] : describeResultParts(outcome, t)
  const detail = detailParts.map(part => part.text).join(' · ')
  const diagnostic =
    outcome !== null &&
    outcome.status !== 'available' &&
    typeof outcome.code === 'string' &&
    outcome.code.length > 0 &&
    !detail.includes(outcome.code)
      ? outcome.code
      : ''
  return h(
    'li',
    { className: 'dmr-modelRow' },
    h(
      'label',
      { className: 'dmr-modelLabel' },
      h('input', {
        className: 'dmr-check',
        type: 'checkbox',
        checked,
        disabled,
        onChange: () => {
          onToggle(model.id)
        },
      }),
      h(
        'span',
        { className: 'dmr-modelText' },
        h(
          'span',
          { className: 'dmr-modelIdentity' },
          h('span', { className: 'dmr-modelId' }, model.id),
          model.name !== model.id ? h('span', { className: 'dmr-modelName' }, model.name) : null,
          model.nonChat ? h('span', { className: 'dmr-tag' }, t('nonChatBadge')) : null,
        ),
        model.description ? h('span', { className: 'dmr-modelDescription' }, model.description) : null,
        detailParts.length > 0 || diagnostic.length > 0
          ? h(
              'span',
              { className: 'dmr-resultDetail' },
              detailParts.map((part, index) =>
                h(
                  React.Fragment,
                  { key: part.key },
                  index > 0 ? ' · ' : null,
                  part.tier === undefined
                    ? part.text
                    : h('span', { className: `dmr-latency dmr-latency--${part.tier}` }, part.text),
                ),
              ),
              diagnostic.length > 0
                ? h('span', { className: 'dmr-resultCode' }, `${detail.length > 0 ? ' · ' : ''}${diagnostic}`)
                : null,
            )
          : null,
      ),
    ),
    outcome === null ? null : h('span', { className: 'dmr-rowStatus' }, h(StatusBadge, { status: outcome.status, t })),
  )
}
