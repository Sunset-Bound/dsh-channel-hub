import { panel } from "./panel.js";
import { workbuddy } from "./workbuddy.js";
import { trae } from "./trae.js";

window.__ModuleLoader__.load({
  id: "dsh-channel-hub",
  factory(require) {
    return {
      name: "dsh-connect-client",
      inject: ["slots", "locale"],
      apply(ctx) {
        for (const [name, setup] of Object.entries({ panel, workbuddy, trae })) {
          try {
            setup(require)(ctx);
          } catch (error) {
            console.error("[dsh-connect] Failed to mount " + name, error);
          }
        }
      },
    };
  },
});
