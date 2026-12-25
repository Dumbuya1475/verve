import fs from 'node:fs';
import path from 'node:path';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

function parseArgs(argv) {
  const options = {
    verifiedOnly: false,
    includeDisabled: false,
    optedInOnly: false,
    outPath: path.join(process.cwd(), 'exports', 'verve-users.csv'),
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--verified-only') {
      options.verifiedOnly = true;
    } else if (arg === '--include-disabled') {
      options.includeDisabled = true;
    } else if (arg === '--opted-in-only') {
      options.optedInOnly = true;
    } else if (arg === '--out' && argv[i + 1]) {
      options.outPath = path.resolve(process.cwd(), argv[i + 1]);
      i += 1;
    }
  }

  return options;
}

function readEnvLocalValue(key) {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return null;

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = rawLine.indexOf('=');
    if (eqIndex === -1) continue;
    if (rawLine.slice(0, eqIndex).trim() !== key) continue;

    let value = rawLine.slice(eqIndex + 1).trim();
    const quote = value[0];
    if (quote === "'" || quote === '"') {
      const rest = value.slice(1);
      if (rest.endsWith(quote) && rest.length > 0) {
        return rest.slice(0, -1).trim();
      }
      const chunks = [rest];
      for (let j = i + 1; j < lines.length; j += 1) {
        const nextLine = lines[j];
        if (nextLine.trimEnd().endsWith(quote)) {
          chunks.push(nextLine.trimEnd().slice(0, -1));
          return chunks.join('\n').trim();
        }
        chunks.push(nextLine);
      }
      return chunks.join('\n').trim();
    }
    return value;
  }
  return null;
}

function readServiceAccount() {
  let value = process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim() || readEnvLocalValue('FIREBASE_SERVICE_ACCOUNT_KEY');
  if (!value) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_KEY is not set in environment or .env.local.');
  }

  const first = value[0];
  const last = value[value.length - 1];
  if (
    (first === "'" || first === '"') &&
    last === first &&
    value.slice(1, -1).trim().startsWith('{') &&
    value.slice(1, -1).trim().endsWith('}')
  ) {
    value = value.slice(1, -1).trim();
  }

  const parsed = JSON.parse(value);
  if (!parsed?.project_id || !parsed?.client_email || !parsed?.private_key) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_KEY is missing required service-account fields.');
  }

  return {
    projectId: parsed.project_id,
    clientEmail: parsed.client_email,
    privateKey: parsed.private_key,
  };
}

function csvCell(value) {
  const str = value == null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const serviceAccount = readServiceAccount();
  const app = initializeApp(
    {
      credential: cert(serviceAccount),
      projectId: serviceAccount.projectId,
    },
    'verve-export-users',
  );

  const auth = getAuth(app);
  const db = getFirestore(app);

  // Read optional email preferences if any exist.
  const preferencesByUid = new Map();
  try {
    const snapshot = await db.collection('userPreferences').get();
    for (const docSnap of snapshot.docs) {
      const data = docSnap.data();
      if (typeof data?.emailUpdatesOptIn === 'boolean') {
        preferencesByUid.set(docSnap.id, data.emailUpdatesOptIn);
      }
    }
  } catch (err) {
    console.warn('Warning: could not read userPreferences collection; continuing with unspecified opt-in status.');
    console.warn(err instanceof Error ? err.message : String(err));
  }

  const rows = [];
  let totalAuthUsers = 0;
  let skippedNoEmail = 0;
  let skippedDisabled = 0;
  let skippedUnverified = 0;
  let skippedNotOptedIn = 0;
  let optedInCount = 0;

  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    totalAuthUsers += page.users.length;

    for (const user of page.users) {
      const email = user.email?.trim();
      if (!email) {
        skippedNoEmail += 1;
        continue;
      }
      if (!options.includeDisabled && user.disabled) {
        skippedDisabled += 1;
        continue;
      }
      if (options.verifiedOnly && !user.emailVerified) {
        skippedUnverified += 1;
        continue;
      }

      const optIn = preferencesByUid.has(user.uid) ? preferencesByUid.get(user.uid) : null;
      if (optIn === true) optedInCount += 1;
      if (options.optedInOnly && optIn !== true) {
        skippedNotOptedIn += 1;
        continue;
      }

      rows.push([
        email,
        user.displayName ?? '',
        user.emailVerified ? 'true' : 'false',
        user.disabled ? 'true' : 'false',
        user.metadata?.creationTime ?? '',
        user.metadata?.lastSignInTime ?? '',
        optIn === null ? 'unspecified' : String(optIn),
      ]);
    }

    pageToken = page.pageToken;
  } while (pageToken);

  const header = [
    'email',
    'display_name',
    'email_verified',
    'disabled',
    'created_at',
    'last_sign_in_at',
    'email_updates_opt_in',
  ];

  const lines = [header.map(csvCell).join(','), ...rows.map((row) => row.map(csvCell).join(','))];
  fs.mkdirSync(path.dirname(options.outPath), { recursive: true });
  fs.writeFileSync(options.outPath, `${lines.join('\n')}\n`, 'utf8');

  console.log(`Export complete: ${options.outPath}`);
  console.log(`Total Firebase Auth users: ${totalAuthUsers}`);
  console.log(`Exported rows: ${rows.length}`);
  console.log(`Opted-in rows (email_updates_opt_in=true): ${optedInCount}`);
  console.log(`Skipped (no email): ${skippedNoEmail}`);
  console.log(`Skipped (disabled): ${skippedDisabled}`);
  console.log(`Skipped (unverified): ${skippedUnverified}`);
  console.log(`Skipped (not opted in): ${skippedNotOptedIn}`);
}

main().catch((err) => {
  console.error('Failed to export users CSV:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
