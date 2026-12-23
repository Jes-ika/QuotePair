/**
 * Settings for the command-line tools, read the way the server reads them:
 * from the project's .env.local, with QP_* names only, and with the process
 * environment winning. Nothing here ever prints a key.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readSettings, type Env, type Settings } from "../src/lib/env.ts";

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** KEY=VALUE lines from a .env file; quotes around a value are dropped. */
export function readEnvFile(file: string): Env {
  const fromFile: Env = {};
  if (!file) return fromFile;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
    if (!match) continue;
    const value = match[2]!.trim();
    fromFile[match[1]!] = /^["'].*["']$/.test(value) ? value.slice(1, -1) : value;
  }
  return fromFile;
}

export function loadSettings(envFile = path.join(projectRoot, ".env.local")): Settings {
  return readSettings({ ...readEnvFile(envFile), ...process.env });
}

/** Options shared by the tools: `--name value` and `--flag`. */
export function parseOptions(argv: string[], flags: string[] = []): { options: Record<string, string | true>; positional: string[] } {
  const options: Record<string, string | true> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (flags.includes(name)) options[name] = true;
    else {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) throw new Error(`${arg} needs a value`);
      options[name] = value;
      i += 1;
    }
  }
  return { options, positional };
}
