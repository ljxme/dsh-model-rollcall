import { type ConfigSource, DEFAULT_CONFIG } from './config.js'
import { createRouteHandlers, type RouteHandlers, type RouteLlmService } from './routes.js'
import type { SettingsService } from './save.js'

export type { Config as RollcallConfig } from './config.js'
export { Config } from './config.js'

export const name = 'dsh-model-rollcall'
export const inject = ['llm']

export const ROUTES = Object.freeze({
  catalog: '/dsh-model-rollcall/catalog',
  probe: '/dsh-model-rollcall/probe',
  refresh: '/dsh-model-rollcall/refresh',
  save: '/dsh-model-rollcall/save',
  restore: '/dsh-model-rollcall/restore',
})

interface WebRoute {
  kind: 'exact'
  path: string
  handler: RouteHandlers[keyof RouteHandlers]
}

interface WebServerService {
  register(route: WebRoute): () => void
}

interface WebContext {
  webServer: WebServerService
  effect(factory: () => () => void, label?: string): void
}

interface SettingsPresentationService {
  configure(presentation: { auto?: boolean }, owner?: unknown): () => void
}

interface SettingsPresentationContext {
  settings: SettingsPresentationService
  effect(factory: () => () => void, label?: string): void
}

export interface HostContext {
  llm: RouteLlmService
  fiber?: unknown
  get?(name: string): unknown
  inject<T>(services: readonly string[], callback: (scope: T) => void): void
}

export function apply(ctx: HostContext, config: ConfigSource = DEFAULT_CONFIG): void {
  const getSettings = (): SettingsService | undefined => {
    try {
      const service = typeof ctx.get === 'function' ? ctx.get('settings') : undefined
      return service !== null && typeof service === 'object' ? (service as SettingsService) : undefined
    } catch {
      return undefined
    }
  }
  const handlers = createRouteHandlers({ llm: ctx.llm, config, settings: getSettings })
  ctx.inject<WebContext>(['webServer'], web => {
    web.effect(() => {
      const disposers: (() => void)[] = []
      try {
        disposers.push(web.webServer.register({ kind: 'exact', path: ROUTES.catalog, handler: handlers.catalog }))
        disposers.push(web.webServer.register({ kind: 'exact', path: ROUTES.probe, handler: handlers.probe }))
        disposers.push(web.webServer.register({ kind: 'exact', path: ROUTES.refresh, handler: handlers.refresh }))
        disposers.push(web.webServer.register({ kind: 'exact', path: ROUTES.save, handler: handlers.save }))
        disposers.push(web.webServer.register({ kind: 'exact', path: ROUTES.restore, handler: handlers.restore }))
      } catch (error: unknown) {
        for (const dispose of disposers.reverse()) dispose()
        throw error
      }
      return () => {
        for (const dispose of disposers.reverse()) dispose()
      }
    }, 'dsh-model-rollcall: local routes')
  })
  if (ctx.fiber !== undefined) {
    ctx.inject<SettingsPresentationContext>(['settings'], scope => {
      const settings = scope.settings
      if (typeof settings?.configure !== 'function') return
      scope.effect(() => settings.configure({ auto: false }, ctx.fiber), 'dsh-model-rollcall: custom settings page')
    })
  }
}
