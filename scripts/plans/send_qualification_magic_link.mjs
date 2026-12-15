// Send a one-time sign-in link for the local qualification frontend.
//
// Usage (from the repository, the local frontend stopped or running):
//   node scripts/plans/send_qualification_magic_link.mjs <owner-email> [--create]
//
// The link goes only to the owner's mailbox: this script never sees, prints or
// stores a token, a password or a session. It uses the public anon key of the
// qualification project read from .env.local, refuses the production project
// and always redirects to the loopback frontend http://127.0.0.1:3136.
// --create allows Supabase Auth to create the passwordless qualification
// account on first use. Without it, an unknown address receives nothing.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

export const PRODUCTION_REF = 'fwuwzoxanrmsobwfnbxe';
export const QUALIFICATION_APP_REDIRECT = 'http://127.0.0.1:3136/dashboard';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function assertQualificationTarget(supabaseUrl, allowedRef) {
  const url = new URL(supabaseUrl);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.supabase.co')) {
    throw new Error('Cible Supabase invalide.');
  }
  const ref = url.hostname.slice(0, -'.supabase.co'.length);
  if (ref === PRODUCTION_REF) throw new Error('Projet de production refusé.');
  if (!allowedRef || ref !== allowedRef) throw new Error('Projet non autorisé pour la qualification.');
  return ref;
}

export function normalizeOwnerEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw new Error('Adresse e-mail invalide.');
  return email;
}

export function buildOtpRequest(email, { createUser }) {
  return {
    email: normalizeOwnerEmail(email),
    options: { emailRedirectTo: QUALIFICATION_APP_REDIRECT, shouldCreateUser: createUser === true },
  };
}

function readEnvFile(path) {
  const entries = readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .filter((line) => /^[A-Z0-9_]+=/.test(line))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).trim()]);
  return Object.fromEntries(entries);
}

async function main(argv) {
  const args = argv.filter((arg) => arg !== '--create');
  if (args.length !== 1) throw new Error('Usage : send_qualification_magic_link.mjs <adresse> [--create]');
  const env = readEnvFile(fileURLToPath(new URL('../../.env.local', import.meta.url)));
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const ref = assertQualificationTarget(url, env.PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF);
  if (!anonKey) throw new Error('Clé publique de qualification absente.');

  const client = createClient(url, anonKey, {
    auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await client.auth.signInWithOtp(buildOtpRequest(args[0], { createUser: argv.includes('--create') }));
  if (error) {
    console.error(JSON.stringify({ project: ref, sent: false, status: error.status ?? null, code: error.code ?? null, message: error.message }));
    process.exitCode = 1;
    return;
  }
  console.log(JSON.stringify({ project: ref, sent: true, redirect: QUALIFICATION_APP_REDIRECT }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : 'Échec.');
    process.exitCode = 1;
  });
}
