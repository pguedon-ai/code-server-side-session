import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

/**
 * Encryption module using AES-256-GCM.
 * The encryption key is derived from a user-provided passphrase using PBKDF2.
 * The encrypted file stores: salt, iv, authTag, and ciphertext.
 */

const PBKDF2_ITERATIONS = 100_000;
const KEY_LENGTH = 32; // 256 bits
const SALT_LENGTH = 16;
const IV_LENGTH = 12; // GCM standard

export interface EncryptedPayload {
  version: 1;
  algorithm: 'aes-256-gcm';
  salt: string; // base64
  iv: string; // base64
  authTag: string; // base64
  ciphertext: string; // base64
}

/**
 * Derive a 256-bit key from a passphrase using PBKDF2.
 */
export function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return crypto.pbkdf2Sync(passphrase, salt, PBKDF2_ITERATIONS, KEY_LENGTH, 'sha256');
}

/**
 * Encrypt a plaintext string using AES-256-GCM.
 * Returns a JSON-serializable payload.
 */
export function encrypt(plaintext: string, passphrase: string): EncryptedPayload {
  const salt = crypto.randomBytes(SALT_LENGTH);
  const key = deriveKey(passphrase, salt);
  const iv = crypto.randomBytes(IV_LENGTH);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    version: 1,
    algorithm: 'aes-256-gcm',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

/**
 * Decrypt an EncryptedPayload back to the original plaintext.
 * Throws if the passphrase is wrong (auth tag verification fails).
 */
export function decrypt(payload: EncryptedPayload, passphrase: string): string {
  const salt = Buffer.from(payload.salt, 'base64');
  const key = deriveKey(passphrase, salt);
  const iv = Buffer.from(payload.iv, 'base64');
  const authTag = Buffer.from(payload.authTag, 'base64');
  const ciphertext = Buffer.from(payload.ciphertext, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Get the default path for the encryption passphrase file.
 * Stored outside the globalStorage to avoid accidental exposure.
 */
export function getPassphraseFilePath(): string {
  return path.join(os.homedir(), '.config', 'code-server-secrets-sync', 'passphrase.key');
}

/**
 * Save the passphrase to a file with restrictive permissions (chmod 600).
 */
export function savePassphrase(passphrase: string): void {
  const filePath = getPassphraseFilePath();
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  fs.writeFileSync(filePath, passphrase, { mode: 0o600 });
}

/**
 * Load the passphrase from the file.
 * Returns null if the file doesn't exist.
 */
export function loadPassphrase(): string | null {
  const filePath = getPassphraseFilePath();
  if (!fs.existsSync(filePath)) {
    return null;
  }
  return fs.readFileSync(filePath, 'utf8').trim();
}

/**
 * Check if a passphrase has been set.
 */
export function hasPassphrase(): boolean {
  return fs.existsSync(getPassphraseFilePath());
}
