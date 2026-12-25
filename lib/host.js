import { DEFAULT_CONFIG } from "./config.js";
import { createRouteHandlers } from "./routes.js";
import { Config as Config2 } from "./config.js";
const name = "dsh-model-rollcall";
const inject = ["llm"];
const ROUTES = Object.freeze({
  catalog: "/dsh-model-rollcall/catalog",
  probe: "/dsh-model-rollcall/probe"
});
function apply(ctx, config = DEFAULT_CONFIG) {
  const handlers = createRouteHandlers({ llm: ctx.llm, config });
  ctx.inject(["webServer"], (web) => {
    web.effect(() => {
      const disposers = [];
      try {
        disposers.push(web.webServer.register({ kind: "exact", path: ROUTES.catalog, handler: handlers.catalog }));
        disposers.push(web.webServer.register({ kind: "exact", path: ROUTES.probe, handler: handlers.probe }));
      } catch (error) {
        for (const dispose of disposers.reverse()) dispose();
        throw error;
      }
      return () => {
        for (const dispose of disposers.reverse()) dispose();
      };
    }, "dsh-model-rollcall: local routes");
  });
}
export {
  Config2 as Config,
  ROUTES,
  apply,
  inject,
  name
};
