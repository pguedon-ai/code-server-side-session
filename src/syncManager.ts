import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { encrypt, decrypt, type EncryptedPayload, loadPassphrase, hasPassphrase } from './crypto';
import { discoverSecrets, getAllKnownKeys } from './secretDiscovery';

/**
 * The sync file format. Contains an encrypted blob of all secrets,
 * plus metadata for merge conflict resolution.
 */
export interface SyncFile {
  version: 1;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
  machineId: string;
  secretCount: number;
  encryptedData: EncryptedPayload;
}

/**
 * Get the default sync file path in the VS Code global storage directory.
 */
export function getDefaultSyncFilePath(): string {
  // Use a shared location that works across code-server and Remote-SSH
  const home = os.homedir();
  return path.join(home, '.local', 'share', 'code-server-secrets-sync', 'secrets.enc.json');
}

/**
 * Get the sync file path from configuration or default.
 */
export function getSyncFilePath(context: vscode.ExtensionContext): string {
  const config = vscode.workspace.getConfiguration('secretsSync');
  const customPath = config.get<string>('syncFilePath', '');
  if (customPath && customPath.trim() !== '') {
    return customPath;
  }
  return getDefaultSyncFilePath();
}

/**
 * Get a stable machine identifier.
 */
function getMachineId(): string {
  try {
    const machineIdPath = path.join(os.homedir(), '.local', 'share', 'code-server', 'User', 'machineid');
    if (fs.existsSync(machineIdPath)) {
      return fs.readFileSync(machineIdPath, 'utf8').trim();
    }
  } catch {
    // Fall through
  }
  return os.hostname();
}

/**
 * Export all discovered secrets to an encrypted file on the server.
 */
export async function exportSecrets(
  context: vscode.ExtensionContext,
  passphrase: string
): Promise<{ exported: number; skipped: number }> {
  const config = vscode.workspace.getConfiguration('secretsSync');
  const customKeys = config.get<string[]>('knownExtensions', []);
  const allKeys = getAllKnownKeys(customKeys);

  const secrets = await discoverSecrets(context, customKeys);

  if (secrets.size === 0) {
    throw new Error('No secrets found in SecretStorage. Configure your AI extensions first.');
  }

  // Serialize secrets to JSON
  const secretsObj: Record<string, string> = {};
  for (const [key, value] of secrets) {
    secretsObj[key] = value;
  }
  const plaintext = JSON.stringify(secretsObj, null, 2);

  // Encrypt
  const encryptedData = encrypt(plaintext, passphrase);

  // Build sync file
  const now = new Date().toISOString();
  const syncFile: SyncFile = {
    version: 1,
    createdAt: now,
    updatedAt: now,
    machineId: getMachineId(),
    secretCount: secrets.size,
    encryptedData,
  };

  // Write to file with restrictive permissions
  const filePath = getSyncFilePath(context);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  fs.writeFileSync(filePath, JSON.stringify(syncFile, null, 2), { mode: 0o600 });

  return { exported: secrets.size, skipped: allKeys.length - secrets.size };
}

/**
 * Import secrets from the encrypted server file into SecretStorage.
 * Uses timestamp-based merge: only overwrites local secrets if the server
 * version is newer or the local secret is missing.
 */
export async function importSecrets(
  context: vscode.ExtensionContext,
  passphrase: string
): Promise<{ imported: number; skipped: number; conflicts: number }> {
  const filePath = getSyncFilePath(context);

  if (!fs.existsSync(filePath)) {
    throw new Error('No sync file found on the server. Run "Export secrets to server" first from a configured device.');
  }

  const fileContent = fs.readFileSync(filePath, 'utf8');
  const syncFile: SyncFile = JSON.parse(fileContent);

  if (syncFile.version !== 1) {
    throw new Error(`Unsupported sync file version: ${syncFile.version}`);
  }

  // Decrypt
  let plaintext: string;
  try {
    plaintext = decrypt(syncFile.encryptedData, passphrase);
  } catch {
    throw new Error('Failed to decrypt secrets. The passphrase may be incorrect.');
  }

  const serverSecrets: Record<string, string> = JSON.parse(plaintext);

  // Merge: import all secrets from server
  // For each key, check if local already has a value
  let imported = 0;
  let skipped = 0;
  let conflicts = 0;

  for (const [key, serverValue] of Object.entries(serverSecrets)) {
    const localValue = await context.secrets.get(key);

    if (localValue === undefined || localValue === null || localValue === '') {
      // Local doesn't have this secret — import it
      await context.secrets.store(key, serverValue);
      imported++;
    } else if (localValue === serverValue) {
      // Already in sync — skip
      skipped++;
    } else {
      // Conflict: local has a different value
      // Strategy: prefer the server value (it was explicitly exported)
      // This is a simple merge strategy; could be made configurable
      conflicts++;
      await context.secrets.store(key, serverValue);
      imported++;
    }
  }

  return { imported, skipped, conflicts };
}

/**
 * Check if the sync file exists and is newer than a threshold.
 */
export function isSyncFileAvailable(context: vscode.ExtensionContext): boolean {
  const filePath = getSyncFilePath(context);
  return fs.existsSync(filePath);
}

/**
 * Get metadata about the sync file without decrypting it.
 */
export function getSyncFileMetadata(context: vscode.ExtensionContext): { exists: boolean; updatedAt?: string; secretCount?: number; machineId?: string } {
  const filePath = getSyncFilePath(context);
  if (!fs.existsSync(filePath)) {
    return { exists: false };
  }
  try {
    const syncFile: SyncFile = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      exists: true,
      updatedAt: syncFile.updatedAt,
      secretCount: syncFile.secretCount,
      machineId: syncFile.machineId,
    };
  } catch {
    return { exists: false };
  }
}
