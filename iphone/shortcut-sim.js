/*
 * Runs a generated Shortcut (the same action list that goes into the file) the
 * way the Shortcuts app would, so the iPhone version can be tested without an
 * iPhone. It only knows the actions Rinse uses.
 *
 * Where Shortcuts' exact behavior isn't certain (for example, whether empty
 * text counts as "has any value"), the simulator refuses with an error instead
 * of guessing, so the Shortcut is built never to depend on those cases.
 *
 * Every regular expression it runs is recorded, so tests/icu-check.py can
 * replay them with ICU, the regex engine Apple's Shortcuts uses.
 */
"use strict";

const OBJECT_REPLACEMENT = "￼";

class Unsure extends Error {}

function simulate(shortcut, options) {
  const opts = Object.assign({ input: null, clipboard: "", expand: () => null, regexLog: null }, options);
  const actions = shortcut.WFWorkflowActions;
  const outputs = {};
  const vars = {};
  const loops = []; // { start, items, index, kind }
  const state = { clipboard: opts.clipboard, notifications: [], clipboardWrites: 0, shared: [], steps: 0, expanded: [] };

  // ----- values -----
  // text: string; list: array; match: { match, groups }; dictionary: plain object; nothing: null

  function asText(v) {
    if (v === null || v === undefined) return "";
    if (typeof v === "string") return v;
    if (typeof v === "number") return String(v);
    if (Array.isArray(v)) {
      if (v.hasEmpty) throw new Unsure("reading matches that include an empty one");
      return v.map(asText).join("\n");
    }
    if (v.match !== undefined) return v.match;
    throw new Unsure("turning a dictionary into text");
  }

  function asList(v) {
    if (v === null || v === undefined) return [];
    if (v.hasEmpty) throw new Unsure("going through matches that include an empty one");
    return Array.isArray(v) ? v : [v];
  }

  function hasValue(v) {
    if (v === null || v === undefined) return false;
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === "string" && v === "") throw new Unsure('"has any value" on empty text');
    return true;
  }

  function resolve(ref) {
    switch (ref.Type) {
      case "ActionOutput":
        if (!(ref.OutputUUID in outputs)) throw new Error("uses the result of an action that hasn't run: " + ref.OutputName);
        return outputs[ref.OutputUUID];
      case "ExtensionInput":
        return opts.input;
      case "Variable": {
        const repeat = /^Repeat Item(?: (\d+))?$/.exec(ref.VariableName);
        if (repeat) {
          const depth = repeat[1] ? Number(repeat[1]) : 1;
          const loop = loops[depth - 1];
          if (!loop || loop.kind !== "each") throw new Error(`no loop for ${ref.VariableName}`);
          return loop.items[loop.index];
        }
        if (!(ref.VariableName in vars)) throw new Unsure("reads variable " + ref.VariableName + " before it is set");
        return vars[ref.VariableName];
      }
      default:
        throw new Error("unknown variable type " + ref.Type);
    }
  }

  function param(p) {
    if (p === undefined) return null;
    if (typeof p === "string" || typeof p === "number" || typeof p === "boolean") return p;
    if (p.WFSerializationType === "WFTextTokenAttachment") return resolve(p.Value);
    if (p.WFSerializationType === "WFTextTokenString") {
      const { string, attachmentsByRange } = p.Value;
      const at = {};
      for (const range of Object.keys(attachmentsByRange)) at[Number(/^\{(\d+), 1\}$/.exec(range)[1])] = attachmentsByRange[range];
      let out = "";
      for (let i = 0; i < string.length; i++) {
        if (string.charAt(i) === OBJECT_REPLACEMENT && at[i]) out += asText(resolve(at[i]));
        else out += string.charAt(i);
      }
      return out;
    }
    throw new Error("unknown parameter " + JSON.stringify(p));
  }

  function textParam(p) { return asText(param(p)); }

  // ----- regular expressions (JavaScript here; replayed with ICU by tests/icu-check.py) -----

  function regex(pattern, caseSensitive, global) {
    if (pattern === "") throw new Unsure("an empty regular expression");
    return new RegExp(pattern, (caseSensitive ? "" : "i") + (global ? "g" : ""));
  }

  function matchText(text, pattern, caseSensitive) {
    const re = regex(pattern, caseSensitive, true);
    const found = [];
    for (const m of text.matchAll(re)) {
      found.push({ match: m[0], groups: m.slice(1).map((g) => (g === undefined ? null : g)) });
    }
    // Engines differ on empty matches (".*" also matches the nothing at the end), so a
    // list with one is fine to test for "any value" but not to read.
    if (found.some((f) => f.match === "")) found.hasEmpty = true;
    if (opts.regexLog) opts.regexLog.push({ op: "match", pattern, caseSensitive: !!caseSensitive, text, result: found });
    return found;
  }

  function replaceText(text, pattern, replacement, caseSensitive) {
    if (/\\|\$[^0-9]|\$$/.test(replacement)) throw new Unsure("a replacement with special characters: " + replacement);
    const out = text.replace(regex(pattern, caseSensitive, true), replacement);
    if (opts.regexLog) opts.regexLog.push({ op: "replace", pattern, caseSensitive: !!caseSensitive, text, replacement, result: out });
    return out;
  }

  // ----- control flow -----

  function findEnd(from, group, modes) {
    for (let i = from + 1; i < actions.length; i++) {
      const p = actions[i].WFWorkflowActionParameters;
      if (p.GroupingIdentifier === group && modes.includes(p.WFControlFlowMode)) return i;
    }
    throw new Error("unclosed block");
  }

  function condition(p) {
    const value = param(p.WFInput.Variable);
    switch (p.WFCondition) {
      case 100: return hasValue(value);
      case 101: return !hasValue(value);
      case 4: return compareText(value, p.WFConditionalActionString) === true;
      case 5: return compareText(value, p.WFConditionalActionString) === false;
      case 99: return textOf(value).includes(textParam(p.WFConditionalActionString));
      case 2: return Number(asText(value)) > p.WFNumberValue;
      default: throw new Error("unknown condition " + p.WFCondition);
    }
  }

  function textOf(value) {
    if (Array.isArray(value) || (value && typeof value === "object")) throw new Unsure("comparing a list as text");
    return asText(value);
  }

  // Shortcuts may compare text ignoring case; only answer when that can't matter.
  function compareText(value, expected) {
    const a = textOf(value);
    const b = textParam(expected);
    if (a === b) return true;
    if (a.toLowerCase() === b.toLowerCase()) throw new Unsure(`comparing "${a}" and "${b}", which differ only in case`);
    return false;
  }

  // ----- run -----

  let pc = 0;
  while (pc < actions.length) {
    if (++state.steps > 2000000) throw new Error("runs too long");
    const action = actions[pc];
    const id = action.WFWorkflowActionIdentifier.replace("is.workflow.actions.", "");
    const p = action.WFWorkflowActionParameters;
    let out;
    let next = pc + 1;

    switch (id) {
      case "comment":
        break;
      case "gettext":
        out = textParam(p.WFTextActionText);
        break;
      case "setvariable":
        vars[p.WFVariableName] = param(p.WFInput);
        break;
      case "text.match":
        out = matchText(textParam(p.text), textParam(p.WFMatchTextPattern), p.WFMatchTextCaseSensitive);
        break;
      case "getitemfromlist": {
        if (p.WFItemSpecifier !== "First Item") throw new Error("unsupported list action");
        const list = asList(param(p.WFInput));
        out = list.length ? list[0] : null;
        break;
      }
      case "text.match.getgroup": {
        const m = param(p.matches);
        const items = asList(m);
        if (items.length !== 1 || items[0].groups === undefined) throw new Unsure("getting a group from " + items.length + " matches");
        const g = items[0].groups[p.WFGroupIndex - 1];
        if (g === undefined) throw new Error("no such group");
        if (g === null) throw new Unsure("a group that didn't take part in the match");
        out = g;
        break;
      }
      case "text.replace":
        if (!p.WFReplaceTextRegularExpression) throw new Error("only regex replacing is used");
        out = replaceText(textParam(p.WFInput), textParam(p.WFReplaceTextFind), p.WFReplaceTextReplace, p.WFReplaceTextCaseSensitive);
        break;
      case "text.split":
        if (p.WFTextSeparator !== "Custom") throw new Error("only custom separators are used");
        out = textParam(p.text).split(p.WFTextCustomSeparator);
        break;
      case "text.changecase":
        if (p.WFCaseType !== "lowercase") throw new Error("only lowercase is used");
        out = textParam(p.text).toLowerCase();
        break;
      case "detect.dictionary":
        out = JSON.parse(asText(param(p.WFInput)));
        break;
      case "getvalueforkey": {
        const dict = param(p.WFInput);
        const key = textParam(p.WFDictionaryKey);
        if (key.includes(".")) throw new Unsure("a dictionary key with a dot (Shortcuts may read it as a path)");
        out = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : null;
        break;
      }
      case "urlencode": {
        if (p.WFEncodeMode !== "Decode") throw new Error("only decoding is used");
        const t = textParam(p.WFInput);
        if (t === "") throw new Unsure("decoding empty text");
        if (/\+/.test(t)) throw new Unsure("decoding text with + (Shortcuts may turn it into a space)");
        try { out = decodeURIComponent(t); } catch (e) { throw new Unsure("decoding broken %-codes: " + t); }
        break;
      }
      case "url.expand": {
        const url = textParam(p.URL);
        state.expanded.push(url);
        const found = opts.expand(url);
        out = found === null ? url : found;
        break;
      }
      case "count":
        if (p.WFCountType !== "Characters") throw new Error("only character counts are used");
        out = asText(param(p.Input)).length;
        break;
      case "getclipboard":
        out = state.clipboard;
        break;
      case "setclipboard":
        state.clipboard = asText(param(p.WFInput));
        state.clipboardWrites++;
        break;
      case "notification":
        state.notifications.push(textParam(p.WFNotificationActionBody));
        break;
      case "share":
        state.shared.push(asText(param(p.WFInput)));
        break;
      case "exit":
        next = actions.length;
        break;
      case "conditional": {
        const mode = p.WFControlFlowMode;
        if (mode === 0) {
          if (!condition(p)) {
            const other = findEnd(pc, p.GroupingIdentifier, [1, 2]);
            next = other + 1;
          }
        } else if (mode === 1) {
          next = findEnd(pc, p.GroupingIdentifier, [2]) + 1; // "then" finished: skip "otherwise"
        }
        break;
      }
      case "repeat.each":
      case "repeat.count": {
        const mode = p.WFControlFlowMode;
        const kind = id === "repeat.each" ? "each" : "count";
        if (mode === 0) {
          const items = kind === "each" ? asList(param(p.WFInput)) : new Array(p.WFRepeatCount).fill(null);
          if (!items.length) { next = findEnd(pc, p.GroupingIdentifier, [2]) + 1; break; }
          loops.push({ start: pc, items, index: 0, kind, group: p.GroupingIdentifier });
        } else {
          const loop = loops[loops.length - 1];
          if (loop.group !== p.GroupingIdentifier) throw new Error("loops closed out of order");
          if (++loop.index < loop.items.length) next = loop.start + 1;
          else loops.pop();
        }
        break;
      }
      default:
        throw new Error("the simulator doesn't know " + id);
    }

    if (p.UUID && out !== undefined) outputs[p.UUID] = out;
    pc = next;
  }

  return { clipboard: state.clipboard, notifications: state.notifications, clipboardWrites: state.clipboardWrites, shared: state.shared, steps: state.steps, expanded: state.expanded };
}

module.exports = { simulate, Unsure };
