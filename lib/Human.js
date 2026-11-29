import { signal, effect } from "@preact/signals-core";
import { Command } from "./utils.js";
import { BaseAgent } from "./BaseAgent.js";

class Human extends BaseAgent {
  #finalResponse;
  #humanCallback;

  constructor(humanCallback) {
    super();

    this.#finalResponse = signal();

    if (typeof humanCallback === "function") {
      this.#humanCallback = humanCallback;
    } else if (
      humanCallback &&
      typeof humanCallback === "object" &&
      typeof humanCallback.callback === "function"
    ) {
      this.#humanCallback = humanCallback.callback;
    } else if (humanCallback && typeof humanCallback === "object" && humanCallback.manual === true) {
      this.#humanCallback = null;
    } else {
      this.#humanCallback = (callbackContext) => {
        if (typeof globalThis.prompt === "function") {
          return Promise.resolve(globalThis.prompt(callbackContext));
        }
        return Promise.reject(new Error("No prompt handler or globalThis.prompt available."));
      };
    }

    let activeCallId = 0;

    effect(() => {
      const context = this.context.value;
      const callId = ++activeCallId;

      if (context == "" || context == undefined) {
        return;
      }

      if (context == Command.STOP) {
        this.error.value = undefined;
        this.#finalResponse.value = Command.STOP;
        return;
      }

      if (!this.#humanCallback) {
        return;
      }

      this.error.value = undefined;
      this.#finalResponse.value = undefined;
      try {
        Promise.resolve(this.#humanCallback(context))
          .then((result) => {
            if (callId !== activeCallId) return;
            this.#finalResponse.value = result;
          })
          .catch((err) => {
            if (callId !== activeCallId) return;
            this.error.value = err instanceof Error ? err : new Error(String(err));
          });
      } catch (err) {
        this.error.value = err instanceof Error ? err : new Error(String(err));
      }
    });
  }

  get response() {
    return this.#finalResponse;
  }
}

export { Human };
