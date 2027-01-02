import * as React from 'react'
import type { NumericSettingKey, Translate } from './types.js'

const h = React.createElement

export interface SettingLimits {
  min: number
  max: number
  fallback: number
}

export interface SettingsFieldProps {
  fieldKey: NumericSettingKey
  labelKey: string
  hintKey: string
  value: string
  invalid: boolean
  disabled: boolean
  limits: SettingLimits
  t: Translate
  onChange(key: NumericSettingKey, value: string): void
}

export function SettingsField({
  fieldKey: key,
  labelKey,
  hintKey,
  value,
  invalid,
  disabled,
  limits,
  t,
  onChange,
}: SettingsFieldProps) {
  const describedBy = `dmr-setting-hint-${key}${invalid ? ` dmr-setting-error-${key}` : ''}`
  return h(
    'div',
    { className: 'dmr-settingField' },
    h('label', { htmlFor: `dmr-setting-${key}`, className: 'dmr-settingLabel' }, t(labelKey)),
    h('input', {
      id: `dmr-setting-${key}`,
      className: 'dmr-input',
      type: 'number',
      inputMode: 'numeric',
      min: limits.min,
      max: limits.max,
      step: 1,
      value,
      disabled,
      'aria-invalid': invalid ? true : undefined,
      'aria-describedby': describedBy,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        onChange(key, event.target.value)
      },
    }),
    h(
      'div',
      { className: 'dmr-settingHelp' },
      h('p', { id: `dmr-setting-hint-${key}`, className: 'dmr-help' }, t(hintKey)),
      invalid
        ? h(
            'p',
            { id: `dmr-setting-error-${key}`, className: 'dmr-fieldError', role: 'alert' },
            t('settingsRangeError', { min: limits.min, max: limits.max }),
          )
        : null,
    ),
  )
}
