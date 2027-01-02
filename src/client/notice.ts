import * as React from 'react'

const h = React.createElement

export interface NoticeProps {
  tone?: 'default' | 'error' | 'success'
  role?: 'status' | 'alert'
  live?: boolean
  children?: React.ReactNode
}

export function Notice({ tone = 'default', role, live = false, children }: NoticeProps) {
  return h(
    'p',
    {
      className: tone === 'default' ? 'dmr-message' : `dmr-message dmr-message--${tone}`,
      ...(role === undefined ? {} : { role }),
      ...(live ? { 'aria-live': 'polite' } : {}),
    },
    children,
  )
}
