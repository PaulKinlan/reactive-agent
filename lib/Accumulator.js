import { effect } from "@preact/signals-core";
import { Command } from "./utils.js";
import { BaseAgent } from "./BaseAgent.js";

/*
  Because we don't have memory, we might want to accumulate context at some point in a graph.
*/
class Accumulator extends BaseAgent {
  #internalList = [];

  constructor() {
    super();
    effect(() => {
      const context = this.context.value;

      if (context === Command.STOP) {
        this.response.value = [...this.#internalList];
        this.#internalList = [];
      } else if (context == undefined) {
        if (this.#internalList.length > 0) {
          this.response.value = [...this.#internalList];
          this.#internalList = [];
        }
      } else {
        this.#internalList.push(context);
      }
    });
  }
}

export { Accumulator };
