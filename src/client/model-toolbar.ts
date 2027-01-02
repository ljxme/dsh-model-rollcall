import * as React from 'react'
import type { Translate } from './types.js'

const h = React.createElement

export interface ModelToolbarProps {
  query: string
  busy: boolean
  loading: boolean
  refreshing: boolean
  selectedCount: number
  total: number
  hintId: string
  t: Translate
  onQueryChange(value: string): void
  onRefresh(): void
  onSelectAll(): void
  onClearAll(): void
}

export function ModelToolbar({
  query,
  busy,
  loading,
  refreshing,
  selectedCount,
  total,
  hintId,
  t,
  onQueryChange,
  onRefresh,
  onSelectAll,
  onClearAll,
}: ModelToolbarProps) {
  return h(
    'div',
    { className: 'dmr-modelToolbar' },
    h('input', {
      className: 'dmr-input',
      type: 'search',
      value: query,
      placeholder: t('filterPlaceholder'),
      'aria-label': t('filterAria'),
      disabled: busy,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        onQueryChange(event.target.value)
      },
    }),
    h(
      'button',
      {
        type: 'button',
        className: 'dmr-btn dmr-btn--small',
        'aria-describedby': hintId,
        disabled: busy || loading,
        onClick: onRefresh,
      },
      refreshing ? t('refreshingModels') : t('refreshModels'),
    ),
    h(
      'button',
      { type: 'button', className: 'dmr-btn dmr-btn--small', disabled: busy, onClick: onSelectAll },
      t('selectAll'),
    ),
    h(
      'button',
      { type: 'button', className: 'dmr-btn dmr-btn--small', disabled: busy, onClick: onClearAll },
      t('clearAll'),
    ),
    h('span', { className: 'dmr-count' }, t('selectedCount', { selected: selectedCount, total })),
  )
}
