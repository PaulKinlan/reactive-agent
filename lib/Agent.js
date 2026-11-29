import { computed, effect, signal } from "@preact/signals-core";
import {
  prompt as chromeLegacyPrompt,
  ChromePromptConfiguration,
} from "@paulkinlan/reactive-prompt/chrome";
import { Command, isSignal } from "./utils.js";
import { BaseAgent } from "./BaseAgent.js";

function interpolateTemplate(strings, values) {
  let result = "";
  for (let i = 0; i < strings.length; i += 1) {
    result += strings[i];
    if (i < values.length) {
      const val = values[i];
      if (val instanceof ChromePromptConfiguration) continue;
      result += isSignal(val) ? String(val.value ?? "") : String(val ?? "");
    }
  }
  return result;
}

function runWithDefaultChromePrompt(strings, ...values) {
  const out = signal();

  if ("ai" in globalThis && globalThis.ai?.languageModel) {
    try {
      return chromeLegacyPrompt(strings, ...values);
    } catch (err) {
      return Promise.reject(err);
    }
  }

  if ("LanguageModel" in globalThis && typeof globalThis.LanguageModel?.availability === "function") {
    const promptText = interpolateTemplate(strings, values);
    (async () => {
      const availability = await globalThis.LanguageModel.availability();
      if (availability === "unavailable") {
        throw new Error("The Chrome Prompt API ('LanguageModel') is unavailable on this device.");
      }
      if (
        availability !== "available" &&
        typeof navigator !== "undefined" &&
        navigator.userActivation &&
        !navigator.userActivation.isActive
      ) {
        throw new Error(
          `The Chrome Prompt API model is ${availability}. Interact with the page to trigger model download.`
        );
      }
      const session = await globalThis.LanguageModel.create();
      try {
        out.value = await session.prompt(promptText);
      } finally {
        session.destroy?.();
      }
    })().catch((err) => {
      out.value = err instanceof Error ? err : new Error(String(err));
    });
    return out;
  }

  return Promise.reject(
    new Error(
      "The Chrome Prompt API ('LanguageModel' or 'ai.languageModel') is not enabled in this browser."
    )
  );
}

class Agent extends BaseAgent {
  #persona;
  #task;
  #baseResponse;
  #promptFn;

  constructor({ task, persona, prompt } = {}) {
    super();

    this.#persona = isSignal(persona) ? persona : signal(persona);
    this.#task = isSignal(task) ? task : signal(task);
    this.#baseResponse = super.response;
    this.#promptFn = typeof prompt === "function" ? prompt : null;

    let activeRequestId = 0;
    let disposePromptObserver = null;

    const promptRequest = computed(() => {
      const context = this.context?.value;
      if (context == undefined) {
        return { kind: "empty" };
      }

      if (context == Command.STOP) {
        return { kind: "stop" };
      }

      const personaText = this.#persona.value ?? "";
      const taskText = this.#task.value ?? "";

      const invokePrompt = (fn) =>
        fn`${personaText}

Context: ${context}${new ChromePromptConfiguration({
          debug: false,
        })}

Task: ${taskText}
`;

      try {
        const result = this.#promptFn
          ? invokePrompt(this.#promptFn)
          : runWithDefaultChromePrompt`${personaText}

Context: ${context}${new ChromePromptConfiguration({
              debug: false,
            })}

Task: ${taskText}
`;
        return { kind: "result", result };
      } catch (err) {
        return {
          kind: "error",
          error: err instanceof Error ? err : new Error(String(err)),
        };
      }
    });

    effect(() => {
      const req = promptRequest.value;
      const requestId = ++activeRequestId;

      if (disposePromptObserver) {
        disposePromptObserver();
        disposePromptObserver = null;
      }

      if (req.kind === "empty") {
        this.error.value = undefined;
        this.#baseResponse.value = undefined;
        return;
      }

      if (req.kind === "stop") {
        this.error.value = undefined;
        this.#baseResponse.value = Command.STOP;
        return;
      }

      if (req.kind === "error") {
        this.error.value = req.error;
        this.#baseResponse.value = undefined;
        return;
      }

      const { result } = req;

      if (result && typeof result.then === "function") {
        this.error.value = undefined;
        this.#baseResponse.value = undefined;
        result
          .then((resolved) => {
            if (requestId !== activeRequestId) return;
            this.#baseResponse.value = isSignal(resolved) ? resolved.value : resolved;
          })
          .catch((err) => {
            if (requestId !== activeRequestId) return;
            this.error.value = err instanceof Error ? err : new Error(String(err));
            this.#baseResponse.value = undefined;
          });
        return;
      }

      if (isSignal(result)) {
        this.error.value = undefined;
        this.#baseResponse.value = undefined;
        disposePromptObserver = effect(() => {
          if (requestId !== activeRequestId) return;
          const val = result.value;
          if (val instanceof Error) {
            this.error.value = val;
            this.#baseResponse.value = undefined;
          } else if (val !== undefined) {
            this.#baseResponse.value = val;
          }
        });
        return;
      }

      this.error.value = undefined;
      this.#baseResponse.value = result;
    });
  }

  get persona() {
    return this.#persona;
  }

  set persona(val) {
    this.#persona.value = isSignal(val) ? val.value : val;
  }

  get task() {
    return this.#task;
  }

  set task(val) {
    this.#task.value = isSignal(val) ? val.value : val;
  }

  get response() {
    return this.#baseResponse;
  }
}

export { Agent };
