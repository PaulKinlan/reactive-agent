import { signal } from "@preact/signals-core";
import { isSignal } from "./utils.js";

export class BaseAgent {
  #context;
  #response;
  #error;

  constructor() {
    this.#context = signal();
    this.#response = signal();
    this.#error = signal();
  }

  get context() {
    return this.#context;
  }

  set context(val) {
    this.#context.value = isSignal(val) ? val.value : val;
  }

  get response() {
    return this.#response;
  }

  get error() {
    return this.#error;
  }
}
