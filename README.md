# Reactive Agent

This is a simple library that enables you to build reactive applications using Agents in JavaScript directly in the browser. Agents automatically re-run when their input signals change, allowing you to chain the output of one Agent into the input of another.

It is inspired by [Breadboard](https://github.com/breadboard-ai/breadboard), builds on top of [`@paulkinlan/reactive-prompt`](https://github.com/paulkinlan/reactive-prompt) and `@preact/signals-core`, and works with Chrome's built-in Prompt API (`LanguageModel` or legacy `ai.languageModel`) as well as custom `prompt` providers.

Each agent has a `persona` (how it should think or act), a `task` (what it should do), and a `context` (what data it should work on). Errors are surfaced reactively on `agent.error`.

## Setup

Requires Node.js `>=20`.

```sh
npm install
```

### Build

```sh
npm run build
```

### Run Examples Locally

```sh
npm run dev
```

Then open `/examples/` in Chrome (for example <http://localhost:5173/examples/>).

### Tests

```sh
npm test
```

## Basic Agent

```javascript
import { effect } from "@preact/signals-core";
import { Agent } from "@paulkinlan/reactive-agent";

const interviewer = new Agent({
  persona: "You are an expert researcher interviewing the user about the book they want to write.",
  task: "Offer one concise follow-up question based on the context.",
});

effect(() => {
  if (interviewer.response.value) {
    console.log(interviewer.response.value);
  }
});

interviewer.context.value = "How to build a car";
```

## Human

Represents the user interacting with the program. Pass an async callback, `{ manual: true }`, or omit arguments to fall back to `window.prompt`.

```javascript
import { effect } from "@preact/signals-core";
import { Human } from "@paulkinlan/reactive-agent";

const human = new Human();

effect(() => {
  console.log(human.response.value);
});

human.context.value = "How old are you?";
```

## Planner Agent

The `Planner` takes a `task` and breaks it into steps executed sequentially by `loop`. Its `response` resolves to an array of `{ task, immediateResult }`.

```javascript
import { effect } from "@preact/signals-core";
import { Agent, Planner } from "@paulkinlan/reactive-agent";

const interviewer = new Agent({
  persona: "You are an expert interviewer.",
  task: "Ask one friendly question based on the prompt.",
});

const interviewPlanner = new Planner({
  task: "Come up with ONE question about the topic and goals.",
  loop: interviewer,
});

effect(() => {
  console.log(interviewPlanner.response.value);
});

interviewPlanner.context.value = "The benefits of Market Gardening";
```

## ToolCaller

Selects and invokes a named function from `tools` based on the input `context`, exposing the tool output on `response` and the selected tool name on `lastTool`.

```javascript
import { effect } from "@preact/signals-core";
import { ToolCaller } from "@paulkinlan/reactive-agent";

const toolCaller = new ToolCaller({
  tools: [
    {
      func: function getWeather(location) {
        return `It's Hot in ${location}`;
      },
      description: "Get the weather for a given location",
    },
    {
      func: function getTime(location) {
        return Date.now();
      },
      description: "Get the time for a given location",
    },
  ],
});

effect(() => {
  console.log(toolCaller.response.value);
});

toolCaller.context.value = "What is the weather in London?";
```

## Accumulator

Collects non-empty `context` values until `Command.STOP` (or `undefined` after items have been pushed) is received, then emits the accumulated array on `response`.

```javascript
import { Accumulator, Command } from "@paulkinlan/reactive-agent";

const accumulator = new Accumulator();
accumulator.context.value = "first";
accumulator.context.value = "second";
accumulator.context.value = Command.STOP;
```
