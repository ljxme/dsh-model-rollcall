import * as React from 'react'
import type { SaveListDiff, Translate } from './types.js'

const h = React.createElement
const SAVE_PREVIEW_LIMIT = 8

export function previewIdList(ids: readonly string[], limit = SAVE_PREVIEW_LIMIT): { text: string; extra: number } {
  return { text: ids.slice(0, limit).join(', '), extra: Math.max(0, ids.length - limit) }
}

export interface SaveDialogProps {
  dialogRef: React.RefObject<HTMLDialogElement | null>
  prompt: SaveListDiff
  titleId: string
  t: Translate
  onClose(returnValue: string): void
}

export function SaveDialog({ dialogRef, prompt, titleId, t, onClose }: SaveDialogProps) {
  return h(
    'dialog',
    {
      ref: dialogRef,
      className: 'dmr-dialog',
      'aria-labelledby': titleId,
      onClose: (event: React.SyntheticEvent<HTMLDialogElement>) => {
        onClose(event.currentTarget.returnValue)
      },
    },
    h(
      'form',
      { method: 'dialog', className: 'dmr-dialogForm' },
      h('h3', { id: titleId, className: 'dmr-dialogTitle' }, t('saveConfirmTitle')),
      h('p', { className: 'dmr-dialogText' }, t('saveConfirmIntro')),
      prompt.added.length === 0
        ? null
        : h(
            'p',
            { className: 'dmr-dialogText' },
            t(previewIdList(prompt.added).extra > 0 ? 'saveConfirmAddedMore' : 'saveConfirmAdded', {
              count: prompt.added.length,
              ids: previewIdList(prompt.added).text,
              extra: previewIdList(prompt.added).extra,
            }),
          ),
      prompt.removed.length === 0
        ? null
        : h(
            'p',
            { className: 'dmr-dialogText' },
            t(previewIdList(prompt.removed).extra > 0 ? 'saveConfirmRemovedMore' : 'saveConfirmRemoved', {
              count: prompt.removed.length,
              ids: previewIdList(prompt.removed).text,
              extra: previewIdList(prompt.removed).extra,
            }),
          ),
      h(
        'div',
        { className: 'dmr-dialogActions' },
        h('button', { type: 'submit', className: 'dmr-btn', value: 'cancel', autoFocus: true }, t('saveConfirmCancel')),
        prompt.removed.length > 0
          ? h('button', { type: 'submit', className: 'dmr-btn', value: 'append' }, t('saveConfirmAppend'))
          : null,
        h(
          'button',
          { type: 'submit', className: 'dmr-btn dmr-btn--primary', value: 'replace' },
          t('saveConfirmReplace'),
        ),
      ),
    ),
  )
}
