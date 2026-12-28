#!/usr/bin/env node
/**
 * Issue / list / revoke gateway API keys.
 *
 *   npm run key:new -- --plan free --name "demo"
 *   npm run key:new -- --plan pro  --name "acme" --quota 5000
 *   npm run key:new -- --list
 *   npm run key:new -- --revoke acme
 *
 * The plaintext key is printed ONCE; only its sha256 lands on disk.
 */
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const DATA_DIR = process.env.GATEWAY_DATA_DIR ?? join(process.cwd(), "gateway-data");
const KEYS_PATH = join(DATA_DIR, "keys.json");

function load() {
  if (!existsSync(KEYS_PATH)) return { keys: [] };
  try {
    return JSON.parse(readFileSync(KEYS_PATH, "utf8"));
  } catch {
    return { keys: [] };
  }
}

function save(data) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(KEYS_PATH, JSON.stringify(data, null, 2) + "\n", "utf8");
}

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

const data = load();

if (argv.includes("--list")) {
  if (!data.keys.length) {
    console.log("no keys yet");
  } else {
    for (const k of data.keys) {
      console.log(`${k.revoked_at ? "[revoked] " : ""}${k.name}\t${k.plan}\tquota=${k.monthly_quota}\tcreated=${k.created_at}\tid=${k.id}`);
    }
  }
  process.exit(0);
}

const revoke = flag("--revoke");
if (revoke) {
  const hit = data.keys.find((k) => k.name === revoke && !k.revoked_at);
  if (!hit) {
    console.error(`no active key named ${revoke}`);
    process.exit(1);
  }
  hit.revoked_at = new Date().toISOString();
  save(data);
  console.log(`revoked ${revoke} (id=${hit.id}). Existing clients now get 401.`);
  process.exit(0);
}

const plan = flag("--plan") ?? "free";
const name = flag("--name");
if (!name) {
  console.error("usage: --plan free|pro|enterprise --name <label> [--quota N]");
  process.exit(1);
}
if (data.keys.some((k) => k.name === name && !k.revoked_at)) {
  console.error(`key named ${name} already exists; revoke it first or pick another name`);
  process.exit(1);
}

const defaults = {
  free: Number(process.env.GATEWAY_FREE_QUOTA ?? 50),
  pro: Number(process.env.GATEWAY_PRO_QUOTA ?? 3000),
  enterprise: Number(process.env.GATEWAY_ENTERPRISE_QUOTA ?? 50000),
};
const quota = Number(flag("--quota") ?? defaults[plan] ?? defaults.free);

const raw = `sk_${plan}_${randomBytes(24).toString("hex")}`;
const record = {
  id: randomBytes(6).toString("hex"),
  name,
  plan,
  monthly_quota: quota,
  hash: createHash("sha256").update(raw).digest("hex"),
  created_at: new Date().toISOString().slice(0, 10),
};

data.keys.push(record);
save(data);

console.log(`key for "${name}" (${plan}, ${quota}/month):`);
console.log(`  ${raw}`);
console.log(`only its sha256 is stored in ${KEYS_PATH}; this string is not recoverable.`);
