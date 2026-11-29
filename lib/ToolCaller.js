import { effect, signal } from "@preact/signals-core";
import { Agent } from "./Agent.js";
import { Command, getParameterNames } from "./utils.js";

class ToolCaller extends Agent {
  #tools;
  #finalResponse;
  #lastTool;

  #extractFunctionJSON = function (code) {
    if (code == undefined || typeof code !== "string") return null;

    const trimmed = code.trim();
    const match = trimmed.match(/```([^\n]*)\n([\s\S]+?)\n```/m);
    if (match) {
      const language = match[1].trim().toLowerCase();
      const content = match[2].trim();
      if (language && language !== "json") {
        return null;
      }
      return JSON.parse(content);
    }

    if (trimmed.startsWith("{")) {
      return JSON.parse(trimmed);
    }

    return null;
  };

  constructor({ tools, prompt } = {}) {
    if (!Array.isArray(tools) || tools.length === 0) {
      throw new Error("ToolCaller requires a non-empty tools array.");
    }

    const toolNames = tools.map((tool) => {
      if (typeof tool?.func !== "function" || !tool.func.name) {
        throw new Error("Tools must use a named function");
      }

      return `
+  Function name: ${tool.func.name}
   Function arguments: ${getParameterNames(tool.func).join(", ") || "(none)"}
   Function description: ${tool.description ?? ""}`;
    });

    const persona = `You have access to the following tools: ${toolNames.join("\n+ ")}`;
    const task = `Based on the context, decide which function to use and return a valid JSON object in the following format:
\`\`\`json
{
  "function_name": "name_of_function",
  "function_args": { "arg_name": "arg_value" }
}
\`\`\`
`;
    super({ persona, task, prompt });

    this.#finalResponse = signal();
    this.#lastTool = signal();
    this.#tools = tools;

    let activeCallId = 0;

    effect(() => {
      const result = super.response.value;
      const callId = ++activeCallId;

      if (result == undefined) return;

      if (result === Command.STOP) {
        this.error.value = undefined;
        this.#finalResponse.value = Command.STOP;
        return;
      }

      let parsed;
      try {
        parsed = this.#extractFunctionJSON(result);
      } catch (err) {
        this.error.value = err instanceof Error ? err : new Error(String(err));
        return;
      }

      if (!parsed || typeof parsed !== "object") return;

      const { function_name, function_args } = parsed;
      if (!function_name) return;

      const matchedTool = this.#tools.find((tool) => tool.func.name === function_name);
      if (!matchedTool) {
        this.error.value = new Error(`Unable to find function to call: ${function_name}`);
        return;
      }

      const paramNames = getParameterNames(matchedTool.func);
      let args = [];
      if (Array.isArray(function_args)) {
        args = function_args;
      } else if (function_args && typeof function_args === "object") {
        args = paramNames.map((argName) => function_args[argName]);
      }

      this.error.value = undefined;
      this.#lastTool.value = matchedTool.func.name;

      Promise.resolve()
        .then(() => matchedTool.func(...args))
        .then((output) => {
          if (callId !== activeCallId) return;
          this.#finalResponse.value = output;
        })
        .catch((err) => {
          if (callId !== activeCallId) return;
          this.error.value = err instanceof Error ? err : new Error(String(err));
        });
    });
  }

  get response() {
    return this.#finalResponse;
  }

  get lastTool() {
    return this.#lastTool;
  }

  get tools() {
    return this.#tools;
  }
}

export { ToolCaller };
