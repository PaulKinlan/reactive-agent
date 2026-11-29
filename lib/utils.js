export function isSignal(obj) {
  return (
    obj !== null &&
    obj !== undefined &&
    (typeof obj === "object" || typeof obj === "function") &&
    "brand" in obj &&
    typeof obj.brand === "symbol" &&
    Symbol.keyFor(obj.brand) === "preact-signals"
  );
}

export class Command {
  static get STOP() {
    return "##STOP##";
  }
}

function stripComments(str) {
  return str.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function splitTopLevelParams(paramsString) {
  const params = [];
  let current = "";
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let quote = null;

  for (let i = 0; i < paramsString.length; i += 1) {
    const ch = paramsString[i];
    const prev = i > 0 ? paramsString[i - 1] : "";

    if (quote) {
      current += ch;
      if (ch === quote && prev !== "\\") {
        quote = null;
      }
      continue;
    }

    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      current += ch;
      continue;
    }

    if (ch === "(") parenDepth += 1;
    else if (ch === ")") parenDepth -= 1;
    else if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth -= 1;
    else if (ch === "{") braceDepth += 1;
    else if (ch === "}") braceDepth -= 1;

    if (ch === "," && parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
      params.push(current.trim());
      current = "";
      continue;
    }

    current += ch;
  }

  if (current.trim()) {
    params.push(current.trim());
  }

  return params;
}

export function getParameterNames(func) {
  if (typeof func !== "function") return [];
  const funcString = stripComments(func.toString()).trim();

  // Single-parameter arrow function without parentheses: `x => ...`
  const singleArrowMatch = funcString.match(/^(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/);
  if (singleArrowMatch) {
    return [singleArrowMatch[1]];
  }

  const openParen = funcString.indexOf("(");
  if (openParen === -1) return [];

  let depth = 0;
  let quote = null;
  let closeParen = -1;
  for (let i = openParen; i < funcString.length; i += 1) {
    const ch = funcString[i];
    const prev = i > 0 ? funcString[i - 1] : "";
    if (quote) {
      if (ch === quote && prev !== "\\") quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) {
        closeParen = i;
        break;
      }
    }
  }

  if (closeParen === -1) return [];
  const paramsString = funcString.slice(openParen + 1, closeParen).trim();
  if (!paramsString) return [];

  return splitTopLevelParams(paramsString)
    .map((param) => {
      let namePart = "";
      let pDepth = 0;
      let bDepth = 0;
      let cDepth = 0;
      let q = null;
      for (let i = 0; i < param.length; i += 1) {
        const ch = param[i];
        const prev = i > 0 ? param[i - 1] : "";
        if (q) {
          namePart += ch;
          if (ch === q && prev !== "\\") q = null;
          continue;
        }
        if (ch === "'" || ch === '"' || ch === "`") {
          q = ch;
          namePart += ch;
          continue;
        }
        if (ch === "(") pDepth += 1;
        else if (ch === ")") pDepth -= 1;
        else if (ch === "[") bDepth += 1;
        else if (ch === "]") bDepth -= 1;
        else if (ch === "{") cDepth += 1;
        else if (ch === "}") cDepth -= 1;
        else if (ch === "=" && pDepth === 0 && bDepth === 0 && cDepth === 0) break;
        namePart += ch;
      }
      return namePart.replace(/^\.\.\./, "").trim();
    })
    .filter(Boolean);
}
