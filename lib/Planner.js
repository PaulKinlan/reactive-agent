import { signal, effect } from "@preact/signals-core";
import { Agent } from "./Agent.js";
import { Command } from "./utils.js";

class Planner extends Agent {
  #loop;
  #finalResponse;

  #extractCode = function (code) {
    if (code == undefined || typeof code !== "string") return "";

    const trimmed = code.trim();
    const match = trimmed.match(/```([^\n]*)\n([\s\S]+?)\n```/m);
    if (match) {
      const language = match[1].trim().toLowerCase();
      const content = match[2].trim();

      switch (language) {
        case "json":
          return JSON.parse(content);
        case "html":
          return content;
        default:
          return "";
      }
    }

    if (trimmed.startsWith("{")) {
      return JSON.parse(trimmed);
    }

    return "";
  };

  get response() {
    return this.#finalResponse;
  }

  constructor({ task, loop, prompt } = {}) {
    const persona = `Using the given Context, create a precise plan for the given Task. This plan will be executed by others and your responsibility is to produce a plan that reflects the job.

Your output MUST be valid JSON in the following format:

\`\`\`json
{
  "todo": [{
    "task": "string, The task description. Use action-oriented language, starting with a verb that fits the task."
  }],
  "error": "string, optional. A description of why you're unable to create a plan"
}
\`\`\`
`;
    super({ persona, task, prompt });
    this.#finalResponse = signal();
    this.#loop = loop;

    let disposeLoopEffect = null;
    let activePlanRun = 0;

    effect(() => {
      const response = super.response.value;
      const baseContext = this.context.value;

      if (disposeLoopEffect) {
        disposeLoopEffect();
        disposeLoopEffect = null;
      }

      if (response == undefined) return;

      if (response === Command.STOP) {
        activePlanRun += 1;
        this.error.value = undefined;
        this.#finalResponse.value = Command.STOP;
        return;
      }

      if (typeof response !== "string") return;
      if (baseContext == undefined) return;

      const planRunId = ++activePlanRun;

      try {
        const todo = [];
        const parsed = this.#extractCode(response);

        if (parsed === "") {
          todo.push({ task: response });
        } else if (typeof parsed === "object" && parsed !== null) {
          if (parsed.error && (!Array.isArray(parsed.todo) || parsed.todo.length === 0)) {
            this.error.value = new Error(parsed.error);
            this.#finalResponse.value = [];
            return;
          }
          if (Array.isArray(parsed.todo)) {
            for (const item of parsed.todo) {
              if (typeof item === "string") {
                todo.push({ task: item });
              } else if (item && typeof item === "object" && item.task) {
                todo.push(item);
              }
            }
          }
        }

        if (todo.length === 0) {
          this.error.value = undefined;
          this.#finalResponse.value = [];
          return;
        }

        this.error.value = undefined;

        let index = 0;
        let initialized = false;
        let waitingForStop = false;
        const loopResult = [];

        const dispatchTask = (item) => {
          loopResult.push({ task: item.task });
          queueMicrotask(() => {
            if (planRunId !== activePlanRun) return;
            this.#loop.context.value = `${baseContext}\n\nQuestion: ${item.task}`;
          });
        };

        const dispatchStop = () => {
          waitingForStop = true;
          queueMicrotask(() => {
            if (planRunId !== activePlanRun) return;
            this.#loop.context.value = Command.STOP;
          });
        };

        disposeLoopEffect = effect(() => {
          if (planRunId !== activePlanRun) return;

          const loopOutput = this.#loop.response.value;

          if (!initialized) {
            initialized = true;
            dispatchTask(todo[0]);
            return;
          }

          if (waitingForStop) {
            if (loopOutput === Command.STOP) {
              this.#finalResponse.value = loopResult;
              if (disposeLoopEffect) {
                disposeLoopEffect();
                disposeLoopEffect = null;
              }
            }
            return;
          }

          if (loopOutput == undefined) return;

          if (loopOutput === Command.STOP) {
            this.#finalResponse.value = loopResult;
            if (disposeLoopEffect) {
              disposeLoopEffect();
              disposeLoopEffect = null;
            }
            return;
          }

          loopResult[index].immediateResult = loopOutput;
          index += 1;

          if (index < todo.length) {
            dispatchTask(todo[index]);
          } else {
            dispatchStop();
          }
        });
      } catch (error) {
        this.error.value = error instanceof Error ? error : new Error(String(error));
      }
    });
  }
}

export { Planner };
