#!/usr/bin/env node
// Asks Turnix (turnix.io, owner's choice 2026-12-29) for a relay login that expires and writes the JSON
// the itch.io edition reads (build-itch.mjs --ice-endpoint). Run it daily with a two-day login: a player
// who read the file just before a renewal still has a day left. Whoever can fetch the file can use the
// login until it expires; on the free plan a used-up month refuses new logins and bills nothing.
// It imports nothing from the game, so this one file can be copied to where the job runs.
// The API token comes only from TURNIX_API_TOKEN; no answer or fetch error is ever printed.
// Usage: TURNIX_API_TOKEN=... node write-ice-json.mjs --out FILE [--hours 48] [--region eu-central]

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const API = "https://turnix.io/api/v1/credentials/ice";
const TIMEOUT_MS = 20_000;
// The two the game takes: the fast one, and the one that passes strict firewalls.
const WANTED = [/^turn:[^?]+:3478\?transport=udp$/, /^turns:[^?]+:443\?transport=tcp$/];

export function parseIceArgs(argv) {
  const options = { out: "", hours: 48, region: "eu-central" };
  for (let index = 0; index < argv.length; index += 2) {
    const [name, value] = [argv[index], argv[index + 1]];
    if (!value) throw new Error("Every option needs a value");
    if (name === "--out") options.out = path.resolve(value);
    else if (name === "--hours") options.hours = Number(value);
    else if (name === "--region") options.region = value;
    else throw new Error("Unknown option; see the top of write-ice-json.mjs");
  }
  if (!options.out) throw new Error("--out FILE is missing");
  if (!Number.isInteger(options.hours) || options.hours < 2 || options.hours > 72) throw new Error("--hours must be a whole number from 2 to 72");
  if (!/^[a-z0-9-]+$/.test(options.region)) throw new Error("--region must look like eu-central");
  return options;
}

export async function requestLogin({ hours, region, key, fetchImpl = fetch, now = Date.now }) {
  if (!key) throw new Error("TURNIX_API_TOKEN is not set");
  const ttl = hours * 3600;
  const asked = now();
  let response;
  let body;
  try {
    response = await fetchImpl(API, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      // One fixed region: the players' relay traffic stays there, whichever machine runs the job.
      body: JSON.stringify({ ttl, fixed_region: region }),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) body = await response.json();
  } catch {
    throw new Error("The TURN service could not be reached or sent no JSON");
  }
  if (response.status === 429) throw new Error("The month's relay traffic is used up (429)");
  if (!response.ok) throw new Error(`The TURN service answered ${Number(response.status)}`);
  const { username, credential, urls } = (Array.isArray(body?.iceServers) ? body.iceServers : []).find((server) => server?.credential) ?? {};
  if (typeof username !== "string" || typeof credential !== "string" || !username || !credential) throw new Error("The TURN service sent no login");
  const host = `${region}.turnix.io`;
  const own = (Array.isArray(urls) ? urls : []).filter((url) => typeof url === "string" && url.split(":")[1] === host);
  const taken = WANTED.map((wanted) => own.find((url) => wanted.test(url))).filter(Boolean);
  if (!taken.length) throw new Error("The TURN service named no relay of the region");
  // A login the service did not confirm as expiring must never be published.
  const expires = Date.parse(body.expiresAt);
  if (!(expires > asked && expires <= now() + ttl * 1000 + 60_000)) throw new Error("The TURN service did not confirm that the login expires; nothing was written, revoke the login in its dashboard");
  return { iceServers: [{ urls: taken, username, credential }], expiresAt: new Date(expires).toISOString() };
}

// Written whole or not at all: after a failure the last file stays, and its login still works for a day.
export async function writeIceJson(argv, { env = process.env, ...deps } = {}) {
  const options = parseIceArgs(argv);
  const feed = await requestLogin({ ...options, key: env.TURNIX_API_TOKEN, ...deps });
  fs.mkdirSync(path.dirname(options.out), { recursive: true });
  fs.writeFileSync(`${options.out}.tmp`, `${JSON.stringify(feed)}\n`);
  fs.renameSync(`${options.out}.tmp`, options.out);
  return feed.expiresAt;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    console.log(`write-ice-json: wrote a login that expires ${await writeIceJson(process.argv.slice(2))}`);
  } catch (error) {
    console.error(`write-ice-json: ${error.message}`);
    process.exitCode = 1;
  }
}
