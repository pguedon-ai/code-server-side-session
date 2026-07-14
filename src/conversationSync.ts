import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

/**
 * Conversation Sync Module
 * 
 * Manages the unification of globalStorage directories between code-server (web)
 * and VS Code Remote-SSH so that conversations from AI coding extensions
 * (Roo Code, Zoo Code, Cline, etc.) are shared across all devices.
 * 
 * The approach: create symlinks from .vscode-server/data/User/globalStorage/<extension>
 * to .local/share/code-server/User/globalStorage/<extension> so both environments
 * read/write the same physical files.
 */

/**
 * Known AI coding extensions that store conversations in globalStorage.
 */
export const CONVERSATION_EXTENSIONS: string[] = [
  'rooveterinaryinc.roo-cline',
  'zoocodeorganization.zoo-code',
  'saoudrizwan.claude-dev',
  'saoudrizwan.claude-dev',
  'continue.continue',
];

/**
 * Get the code-server (web) globalStorage path.
 * This is the canonical location.
 */
export function getCodeServerGlobalStoragePath(): string {
  return path.join(os.homedir(), '.local', 'share', 'code-server', 'User', 'globalStorage');
}

/**
 * Get the .vscode-server (Remote-SSH) globalStorage path.
 */
export function getVscodeServerGlobalStoragePath(): string {
  return path.join(os.homedir(), '.vscode-server', 'data', 'User', 'globalStorage');
}

/**
 * Check if a path is a symlink.
 */
function isSymlink(filePath: string): boolean {
  try {
    return fs.lstatSync(filePath).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Get the target of a symlink.
 */
function getSymlinkTarget(filePath: string): string | null {
  try {
    return fs.readlinkSync(filePath);
  } catch {
    return null;
  }
}

export interface SyncResult {
  extension: string;
  action: 'created' | 'already-linked' | 'skipped-exists' | 'error';
  message?: string;
}

/**
 * Create a symlink from .vscode-server globalStorage to code-server globalStorage
 * for a specific extension directory.
 * 
 * If the target already exists as a real directory (not a symlink), it will be
 * backed up and replaced with a symlink, unless skipIfExists is true.
 */
export function linkExtensionGlobalStorage(
  extensionId: string,
  options: { backupExisting?: boolean; skipIfExists?: boolean } = {}
): SyncResult {
  const csPath = path.join(getCodeServerGlobalStoragePath(), extensionId);
  const vscPath = path.join(getVscodeServerGlobalStoragePath(), extensionId);

  // Ensure code-server globalStorage exists
  if (!fs.existsSync(getCodeServerGlobalStoragePath())) {
    return { extension: extensionId, action: 'error', message: 'code-server globalStorage not found' };
  }

  // Check if .vscode-server path is already a symlink pointing to the right place
  if (isSymlink(vscPath)) {
    const target = getSymlinkTarget(vscPath);
    if (target === csPath) {
      return { extension: extensionId, action: 'already-linked' };
    }
    // Wrong target — remove and recreate
    fs.unlinkSync(vscPath);
  } else if (fs.existsSync(vscPath)) {
    // Real directory exists
    if (options.skipIfExists) {
      return { extension: extensionId, action: 'skipped-exists', message: 'Real directory exists, skipped' };
    }
    if (options.backupExisting) {
      const backupPath = vscPath + '.backup.' + Date.now();
      fs.renameSync(vscPath, backupPath);
    } else {
      // Remove the existing directory (user confirmed they don't care about old data)
      fs.rmSync(vscPath, { recursive: true, force: true });
    }
  }

  // Create the symlink
  try {
    fs.symlinkSync(csPath, vscPath, 'dir');
    return { extension: extensionId, action: 'created' };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { extension: extensionId, action: 'error', message };
  }
}

/**
 * Discover all extension directories in code-server globalStorage
 * that could contain conversations.
 */
export function discoverConversationExtensions(): string[] {
  const csPath = getCodeServerGlobalStoragePath();
  if (!fs.existsSync(csPath)) {
    return [];
  }

  const entries = fs.readdirSync(csPath, { withFileTypes: true });
  const extensions: string[] = [];

  for (const entry of entries) {
    if (entry.isDirectory() && entry.name !== 'state.vscdb' && !entry.name.startsWith('.')) {
      // Check if it looks like an extension directory (contains a publisher.name pattern)
      if (entry.name.includes('.')) {
        extensions.push(entry.name);
      }
    }
  }

  return extensions;
}

/**
 * Link all discovered conversation extensions from .vscode-server to code-server.
 */
export function linkAllConversationExtensions(
  options: { backupExisting?: boolean; skipIfExists?: boolean } = {}
): SyncResult[] {
  const extensions = discoverConversationExtensions();
  const results: SyncResult[] = [];

  for (const ext of extensions) {
    results.push(linkExtensionGlobalStorage(ext, options));
  }

  return results;
}

/**
 * Remove a symlink (unlink) for a specific extension.
 */
export function unlinkExtensionGlobalStorage(extensionId: string): SyncResult {
  const vscPath = path.join(getVscodeServerGlobalStoragePath(), extensionId);

  if (!isSymlink(vscPath)) {
    return { extension: extensionId, action: 'error', message: 'Not a symlink' };
  }

  try {
    fs.unlinkSync(vscPath);
    return { extension: extensionId, action: 'created', message: 'Symlink removed' };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { extension: extensionId, action: 'error', message };
  }
}

/**
 * Get the current sync status for all conversation extensions.
 */
export function getConversationSyncStatus(): Array<{ extension: string; linked: boolean; target?: string }> {
  const extensions = discoverConversationExtensions();
  const vscPath = getVscodeServerGlobalStoragePath();

  return extensions.map(ext => {
    const linkPath = path.join(vscPath, ext);
    if (isSymlink(linkPath)) {
      return { extension: ext, linked: true, target: getSymlinkTarget(linkPath) ?? undefined };
    }
    return { extension: ext, linked: false };
  });
}
