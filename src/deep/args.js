// ABOUTME: Reads scanskillsafety's command line: the target, --json, and for --deep its ref, the services it may contact, the
// ABOUTME: plan id that agrees to Claude's reading, the token budget, the model and whether to offer to send; and --send-ok. Anything
// ABOUTME: unknown or malformed is an error.
"use strict";

const { parseArgs } = require("util");
const { SEND_ID } = require("./send");

const OPTIONS = {
  json: { type: "boolean" },
  deep: { type: "boolean" },
  ref: { type: "string" },
  "no-site": { type: "boolean" },
  "no-osv": { type: "boolean" },
  "no-claude": { type: "boolean" },
  "claude-ok": { type: "string" },
  budget: { type: "string" },
  model: { type: "string" },
  "no-send": { type: "boolean" },
};
const DEEP_ONLY = ["ref", "no-site", "no-osv", "no-claude", "claude-ok", "budget", "model", "no-send"];
const DEFAULT_MODEL = "sonnet";

function parseCliArgs(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (err) {
    const unknown = err.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION" && /'([^']+)'/.exec(err.message);
    return { ok: false, error: unknown ? `unknown option ${unknown[1]}` : err.message };
  }
  const { values, positionals } = parsed;
  if (positionals.length !== 1) return { ok: false, error: "give exactly one target" };
  if (!values.deep) {
    const stray = DEEP_ONLY.find((name) => values[name] !== undefined);
    if (stray) return { ok: false, error: `--${stray} needs --deep` };
    return { ok: true, target: positionals[0], json: Boolean(values.json), deep: null };
  }
  if (values["claude-ok"] !== undefined && values["no-claude"]) return { ok: false, error: "--claude-ok agrees to Claude's reading, which --no-claude turns off" };
  let budget = null;
  if (values.budget !== undefined) {
    budget = /^\d+$/.test(values.budget) ? Number(values.budget) : NaN;
    if (!Number.isSafeInteger(budget) || budget < 1) return { ok: false, error: "--budget takes a positive whole number of tokens" };
  }
  return {
    ok: true,
    target: positionals[0],
    json: Boolean(values.json),
    deep: {
      ref: values.ref ?? null,
      site: !values["no-site"],
      osv: !values["no-osv"],
      claude: !values["no-claude"],
      claudeOk: values["claude-ok"] ?? null,
      budget,
      model: values.model ?? DEFAULT_MODEL,
      send: !values["no-send"],
    },
  };
}

const SEND_ID_NEEDED = "--send-ok takes the send id the scan printed";
const isSendOk = (argv) => argv.some((a) => a === "--send-ok" || a.startsWith("--send-ok="));

// --send-ok <id> is a command of its own: it sends findings already saved, so it scans nothing and takes no other option but --json.
function parseSendOkArgs(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: { json: { type: "boolean" }, "send-ok": { type: "string" } }, allowPositionals: true, strict: true });
  } catch (err) {
    if (err.code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE" && /--send-ok/.test(err.message)) return { ok: false, error: SEND_ID_NEEDED };
    return { ok: false, error: "--send-ok takes no option but --json" };
  }
  if (parsed.positionals.length > 0) return { ok: false, error: "--send-ok sends findings already saved and scans nothing: give no target" };
  if (!SEND_ID.test(parsed.values["send-ok"] ?? "")) return { ok: false, error: SEND_ID_NEEDED };
  return { ok: true, id: parsed.values["send-ok"], json: Boolean(parsed.values.json) };
}

module.exports = { parseCliArgs, parseSendOkArgs, isSendOk, DEFAULT_MODEL };
