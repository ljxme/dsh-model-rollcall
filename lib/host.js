import { DEFAULT_CONFIG } from "./config.js";
import { createRouteHandlers } from "./routes.js";
import { Config } from "./config.js";
const name = "dsh-model-rollcall";
const inject = ["llm"];
const ROUTES = Object.freeze({
  catalog: "/dsh-model-rollcall/catalog",
  probe: "/dsh-model-rollcall/probe",
  refresh: "/dsh-model-rollcall/refresh",
  save: "/dsh-model-rollcall/save",
  restore: "/dsh-model-rollcall/restore"
});
function apply(ctx, config = DEFAULT_CONFIG) {
  const getSettings = () => {
    try {
      const service = typeof ctx.get === "function" ? ctx.get("settings") : void 0;
      return service !== null && typeof service === "object" ? service : void 0;
    } catch {
      return void 0;
    }
  };
  const handlers = createRouteHandlers({ llm: ctx.llm, config, settings: getSettings });
  ctx.inject(["webServer"], (web) => {
    web.effect(() => {
      const disposers = [];
      try {
        disposers.push(web.webServer.register({ kind: "exact", path: ROUTES.catalog, handler: handlers.catalog }));
        disposers.push(web.webServer.register({ kind: "exact", path: ROUTES.probe, handler: handlers.probe }));
        disposers.push(web.webServer.register({ kind: "exact", path: ROUTES.refresh, handler: handlers.refresh }));
        disposers.push(web.webServer.register({ kind: "exact", path: ROUTES.save, handler: handlers.save }));
        disposers.push(web.webServer.register({ kind: "exact", path: ROUTES.restore, handler: handlers.restore }));
      } catch (error) {
        for (const dispose of disposers.reverse()) dispose();
        throw error;
      }
      return () => {
        for (const dispose of disposers.reverse()) dispose();
      };
    }, "dsh-model-rollcall: local routes");
  });
  if (ctx.fiber !== void 0) {
    ctx.inject(["settings"], (scope) => {
      const settings = scope.settings;
      if (typeof settings?.configure !== "function") return;
      scope.effect(() => settings.configure({ auto: false }, ctx.fiber), "dsh-model-rollcall: custom settings page");
    });
  }
}
export {
  Config,
  ROUTES,
  apply,
  inject,
  name
};
