import test from "node:test";
import assert from "node:assert/strict";
import { effect, signal } from "@preact/signals-core";
import {
  Accumulator,
  Agent,
  BaseAgent,
  Command,
  Human,
  Planner,
  ToolCaller,
  getParameterNames,
  isSignal,
} from "../lib/index.js";

function interpolate(strings, values) {
  let out = "";
  for (let i = 0; i < strings.length; i += 1) {
    out += strings[i];
    if (i < values.length) {
      const val = values[i];
      if (val && typeof val === "object" && "debug" in val) continue;
      out += isSignal(val) ? String(val.value ?? "") : String(val ?? "");
    }
  }
  return out;
}

const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 15));

test("isSignal safely handles primitives, nullish values, and signals", () => {
  assert.equal(isSignal(null), false);
  assert.equal(isSignal(undefined), false);
  assert.equal(isSignal(42), false);
  assert.equal(isSignal(true), false);
  assert.equal(isSignal("hello"), false);
  assert.equal(isSignal({}), false);
  assert.equal(isSignal(signal("ok")), true);
});

test("getParameterNames extracts parameters across signatures", () => {
  assert.deepEqual(getParameterNames(function empty() {}), []);
  assert.deepEqual(getParameterNames(() => 1), []);
  assert.deepEqual(getParameterNames((x) => x * 2), ["x"]);
  assert.deepEqual(
    getParameterNames(function complex(a, b = "x,y", /* note */ ...rest) {
      return [a, b, rest];
    }),
    ["a", "b", "rest"]
  );
});

test("BaseAgent preserves signal reactivity via context setter", () => {
  const base = new BaseAgent();
  const seen = [];
  const dispose = effect(() => {
    if (base.context.value !== undefined) seen.push(base.context.value);
  });
  base.context = "direct-assign";
  base.context.value = "value-assign";
  dispose();
  assert.deepEqual(seen, ["direct-assign", "value-assign"]);
});

test("Agent runs custom prompt, propagates Command.STOP, and prevents stale overwrites", async () => {
  const resolvers = [];
  const customPrompt = (strings, ...values) => {
    const text = interpolate(strings, values);
    const out = signal();
    resolvers.push({ text, out });
    return out;
  };

  const agent = new Agent({
    persona: "Tester",
    task: "Reply",
    prompt: customPrompt,
  });

  agent.context.value = "first";
  agent.context.value = "second";
  assert.equal(resolvers.length, 2);

  // Resolve older request after newer request already resolved
  resolvers[1].out.value = "answer-second";
  await flushMicrotasks();
  assert.equal(agent.response.value, "answer-second");

  resolvers[0].out.value = "stale-first";
  await flushMicrotasks();
  assert.equal(agent.response.value, "answer-second");

  agent.context.value = Command.STOP;
  assert.equal(agent.response.value, Command.STOP);
});

test("Agent supports modern LanguageModel global and surfaces unavailable API on error signal", async () => {
  const unavailableAgent = new Agent({ persona: "P", task: "T" });
  unavailableAgent.context.value = "hello";
  await flushMicrotasks();
  assert.ok(unavailableAgent.error.value instanceof Error);
  assert.equal(unavailableAgent.response.value, undefined);

  let destroyed = false;
  globalThis.LanguageModel = {
    async availability() {
      return "available";
    },
    async create() {
      return {
        async prompt(text) {
          return `echo:${text.includes("ping") ? "pong" : "other"}`;
        },
        destroy() {
          destroyed = true;
        },
      };
    },
  };

  try {
    const lmAgent = new Agent({ persona: "Helper", task: "Echo" });
    lmAgent.context.value = "ping";
    await flushMicrotasks();
    assert.equal(lmAgent.error.value, undefined);
    assert.equal(lmAgent.response.value, "echo:pong");
    assert.equal(destroyed, true);

    globalThis.LanguageModel.availability = async () => "unavailable";
    const unavailLmAgent = new Agent({ persona: "Helper", task: "Echo" });
    unavailLmAgent.context.value = "ping";
    await flushMicrotasks();
    assert.match(unavailLmAgent.error.value?.message || "", /unavailable/);
  } finally {
    delete globalThis.LanguageModel;
  }
});

test("Human handles callback, manual mode, empty options safely, and Command.STOP", async () => {
  const human = new Human(async (question) => `Answer to: ${question}`);
  human.context.value = "Age?";
  await flushMicrotasks();
  assert.equal(human.response.value, "Answer to: Age?");

  human.context.value = Command.STOP;
  assert.equal(human.response.value, Command.STOP);

  const manualHuman = new Human({ manual: true });
  manualHuman.context.value = "Wait for UI";
  await flushMicrotasks();
  assert.equal(manualHuman.error.value, undefined);
  manualHuman.response.value = "UI answer";
  assert.equal(manualHuman.response.value, "UI answer");

  const origPrompt = globalThis.prompt;
  globalThis.prompt = (q) => `prompted:${q}`;
  try {
    const emptyOptHuman = new Human({});
    emptyOptHuman.context.value = "Name?";
    await flushMicrotasks();
    assert.equal(emptyOptHuman.response.value, "prompted:Name?");
  } finally {
    globalThis.prompt = origPrompt;
  }
});

test("Accumulator collects items and flushes cleanly on Command.STOP", () => {
  const acc = new Accumulator();
  assert.equal(acc.response.value, undefined);

  acc.context.value = "one";
  assert.equal(acc.response.value, undefined);
  acc.context.value = "two";
  acc.context.value = Command.STOP;
  assert.deepEqual(acc.response.value, ["one", "two"]);

  acc.context.value = "three";
  acc.context.value = undefined;
  assert.deepEqual(acc.response.value, ["three"]);
});

test("ToolCaller invokes named synchronous and async tools and exposes lastTool", async () => {
  const mockPrompt = (strings, ...values) => {
    const text = interpolate(strings, values);
    if (text.includes("Tokyo")) {
      return Promise.resolve('```json\n{"function_name": "getWeather", "function_args": {"location": "Tokyo"}}\n```');
    }
    if (text.includes("Context: Run ping")) {
      return Promise.resolve('{"function_name": "ping", "function_args": {}}');
    }
    return Promise.resolve('```json\n{"function_name": "missingTool", "function_args": {}}\n```');
  };

  const caller = new ToolCaller({
    prompt: mockPrompt,
    tools: [
      {
        func: function getWeather(location) {
          return `Sunny in ${location}`;
        },
        description: "Weather lookup",
      },
      {
        func: async function ping() {
          return "pong";
        },
        description: "Zero-arg async ping",
      },
    ],
  });

  caller.context.value = "Weather in Tokyo";
  await flushMicrotasks();
  assert.equal(caller.lastTool.value, "getWeather");
  assert.equal(caller.response.value, "Sunny in Tokyo");
  assert.equal(caller.error.value, undefined);

  caller.context.value = "Run ping";
  await flushMicrotasks();
  assert.equal(caller.lastTool.value, "ping");
  assert.equal(caller.response.value, "pong");

  caller.context.value = "Unknown";
  await flushMicrotasks();
  assert.match(caller.error.value?.message || "", /Unable to find function/);
});

test("Planner executes multi-step plans sequentially across multiple runs without leaks", async () => {
  let run = 0;
  const plannerPrompt = () => {
    run += 1;
    if (run === 1) {
      return Promise.resolve(
        '```json\n{"todo":[{"task":"Ask title"},{"task":"Ask author"}]}\n```'
      );
    }
    return Promise.resolve('```json\n{"todo":[{"task":"Ask summary"}]}\n```');
  };

  // Identical answer across two steps tests same-value resilience in Planner
  const loopHuman = new Human(async () => "SameAnswer");
  const planner = new Planner({
    task: "Plan interview",
    loop: loopHuman,
    prompt: plannerPrompt,
  });

  planner.context.value = "Cars";
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(planner.response.value, [
    { task: "Ask title", immediateResult: "SameAnswer" },
    { task: "Ask author", immediateResult: "SameAnswer" },
  ]);

  planner.context.value = "Boats";
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(planner.response.value, [
    { task: "Ask summary", immediateResult: "SameAnswer" },
  ]);

  planner.context.value = Command.STOP;
  await flushMicrotasks();
  assert.equal(planner.response.value, Command.STOP);
});

test("Planner handles plain-text fallback and empty todo lists without crashing", async () => {
  const loopHuman = new Human(async (q) => `ok:${q.includes("Fallback")}`);

  const textPlanner = new Planner({
    task: "Plan",
    loop: loopHuman,
    prompt: () => Promise.resolve("Fallback single question"),
  });
  textPlanner.context.value = "Topic";
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(textPlanner.response.value, [
    { task: "Fallback single question", immediateResult: "ok:true" },
  ]);

  const emptyPlanner = new Planner({
    task: "Plan",
    loop: loopHuman,
    prompt: () => Promise.resolve('{"todo": []}'),
  });
  emptyPlanner.context.value = "Empty";
  await flushMicrotasks();
  assert.deepEqual(emptyPlanner.response.value, []);
});
