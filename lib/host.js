import { createRouteHandlers } from './routes.js'

export const name = 'dsh-model-rollcall'
export const inject = ['llm']

export const ROUTES = Object.freeze({
  catalog: '/dsh-model-rollcall/catalog',
  probe: '/dsh-model-rollcall/probe',
})

export function apply(ctx) {
  const handlers = createRouteHandlers({ llm: ctx.llm })
  ctx.inject(['webServer'], (web) => {
    web.effect(() => {
      const disposers = []
      try {
        disposers.push(web.webServer.register({ kind: 'exact', path: ROUTES.catalog, handler: handlers.catalog }))
        disposers.push(web.webServer.register({ kind: 'exact', path: ROUTES.probe, handler: handlers.probe }))
      } catch (error) {
        for (const dispose of disposers.reverse()) dispose()
        throw error
      }
      return () => {
        for (const dispose of disposers.reverse()) dispose()
      }
    }, 'dsh-model-rollcall: local routes')
  })
}
