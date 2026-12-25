import { Config, DEFAULT_CONFIG } from './config.js'
import { createRouteHandlers, type RouteHandlers, type RouteLlmService } from './routes.js'

export { Config } from './config.js'
export type { Config as RollcallConfig } from './config.js'

export const name = 'dsh-model-rollcall'
export const inject = ['llm']

export const ROUTES = Object.freeze({
  catalog: '/dsh-model-rollcall/catalog',
  probe: '/dsh-model-rollcall/probe',
})

interface WebRoute {
  kind: 'exact'
  path: string
  handler: RouteHandlers['catalog'] | RouteHandlers['probe']
}

interface WebServerService {
  register(route: WebRoute): () => void
}

interface WebContext {
  webServer: WebServerService
  effect(factory: () => () => void, label?: string): void
}

export interface HostContext {
  llm: RouteLlmService
  inject(services: readonly string[], callback: (ctx: WebContext) => void): void
}

export function apply(ctx: HostContext, config: Readonly<Config> = DEFAULT_CONFIG): void {
  const handlers = createRouteHandlers({ llm: ctx.llm, config })
  ctx.inject(['webServer'], (web) => {
    web.effect(() => {
      const disposers: (() => void)[] = []
      try {
        disposers.push(web.webServer.register({ kind: 'exact', path: ROUTES.catalog, handler: handlers.catalog }))
        disposers.push(web.webServer.register({ kind: 'exact', path: ROUTES.probe, handler: handlers.probe }))
      } catch (error: unknown) {
        for (const dispose of disposers.reverse()) dispose()
        throw error
      }
      return () => {
        for (const dispose of disposers.reverse()) dispose()
      }
    }, 'dsh-model-rollcall: local routes')
  })
}
