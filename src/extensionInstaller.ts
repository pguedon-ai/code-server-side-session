import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

/**
 * Extension Auto-Install Module
 * 
 * Automatically installs AI coding extensions (Zoo Code, Roo Code, Cline, etc.)
 * from code-server's extension directory to .vscode-server's extension directory
 * via symlinks, so they are available regardless of the access method (web or Remote-SSH).
 * 
 * Also updates the extensions.json manifest file so VS Code recognizes the extensions.
 */

/**
 * Known AI coding extensions to auto-install.
 * These are the extension IDs (publisher.name) that should be synced.
 */
export const AI_EXTENSIONS: string[] = [
  'zoocodeorganization.zoo-code',
  'rooveterinaryinc.roo-cline',
  'saoudrizwan.claude-dev',
  'continue.continue',
];

/**
 * Get the code-server extensions directory path.
 */
export function getCodeServerExtensionsPath(): string {
  return path.join(os.homedir(), '.local', 'share', 'code-server', 'extensions');
}

/**
 * Get the .vscode-server extensions directory path.
 */
export function getVscodeServerExtensionsPath(): string {
  return path.join(os.homedir(), '.vscode-server', 'extensions');
}

/**
 * Get the extensions.json manifest path for .vscode-server.
 */
export function getVscodeServerExtensionsJsonPath(): string {
  return path.join(getVscodeServerExtensionsPath(), 'extensions.json');
}

/**
 * Get the extensions.json manifest path for code-server.
 */
export function getCodeServerExtensionsJsonPath(): string {
  return path.join(getCodeServerExtensionsPath(), 'extensions.json');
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
 * Find the actual extension directory name (with version) for a given extension ID.
 * Extension directories are named: publisher.name-version or publisher.name-version-universal
 */
export function findExtensionDir(extensionsPath: string, extensionId: string): string | null {
  if (!fs.existsSync(extensionsPath)) {
    return null;
  }

  const entries = fs.readdirSync(extensionsPath, { withFileTypes: true });
  // Look for directories that start with the extension ID
  for (const entry of entries) {
    if (entry.isDirectory() || entry.isSymbolicLink()) {
      if (entry.name.startsWith(extensionId + '-')) {
        return entry.name;
      }
    }
  }
  return null;
}

export interface InstallResult {
  extensionId: string;
  action: 'installed' | 'already-installed' | 'not-found' | 'error';
  message?: string;
  dirName?: string;
}

/**
 * Install a single extension by creating a symlink from .vscode-server to code-server.
 * Also updates the extensions.json manifest.
 */
export function installExtension(
  extensionId: string,
  options: { updateManifest?: boolean } = { updateManifest: true }
): InstallResult {
  const csExtPath = getCodeServerExtensionsPath();
  const vscExtPath = getVscodeServerExtensionsPath();

  // Find the extension directory in code-server
  const dirName = findExtensionDir(csExtPath, extensionId);
  if (!dirName) {
    return { extensionId, action: 'not-found', message: `Extension not found in code-server: ${extensionId}` };
  }

  const csDir = path.join(csExtPath, dirName);
  const vscDir = path.join(vscExtPath, dirName);

  // Check if already installed (symlink or real directory)
  if (isSymlink(vscDir)) {
    // Already symlinked — check if it points to the right place
    try {
      const target = fs.readlinkSync(vscDir);
      if (target === csDir) {
        return { extensionId, action: 'already-installed', dirName };
      }
      // Wrong target — remove and recreate
      fs.unlinkSync(vscDir);
    } catch {
      // Broken symlink — remove
      try { fs.unlinkSync(vscDir); } catch { /* ignore */ }
    }
  } else if (fs.existsSync(vscDir)) {
    // Real directory exists — already installed (not via symlink)
    return { extensionId, action: 'already-installed', dirName };
  }

  // Create the symlink
  try {
    // Ensure .vscode-server/extensions exists
    if (!fs.existsSync(vscExtPath)) {
      fs.mkdirSync(vscExtPath, { recursive: true });
    }
    fs.symlinkSync(csDir, vscDir, 'dir');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { extensionId, action: 'error', message, dirName };
  }

  // Update the extensions.json manifest
  if (options.updateManifest) {
    try {
      updateExtensionsJson(extensionId, dirName, csDir);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { extensionId, action: 'installed', message: `Symlink created but manifest update failed: ${message}`, dirName };
    }
  }

  return { extensionId, action: 'installed', dirName };
}

/**
 * Update the .vscode-server/extensions/extensions.json manifest to include the extension.
 */
function updateExtensionsJson(extensionId: string, dirName: string, csDir: string): void {
  const jsonPath = getVscodeServerExtensionsJsonPath();
  let extensions: any[] = [];

  // Read existing manifest
  if (fs.existsSync(jsonPath)) {
    try {
      extensions = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    } catch {
      // Corrupt or empty — start fresh
      extensions = [];
    }
  }

  // Check if already in manifest
  const existingIndex = extensions.findIndex(
    (e: any) => e.identifier?.id === extensionId
  );

  // Read the extension's package.json to get metadata
  const pkgJsonPath = path.join(csDir, 'package.json');
  let pkgJson: any = {};
  if (fs.existsSync(pkgJsonPath)) {
    pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  }

  const entry = {
    identifier: { id: extensionId },
    version: pkgJson.version || '0.0.0',
    location: {
      $mid: 1,
      path: path.join(getVscodeServerExtensionsPath(), dirName),
      scheme: 'file',
    },
    relativeLocation: dirName,
    metadata: {
      installedTimestamp: Date.now(),
      pinned: false,
      source: 'gallery',
      id: extensionId,
    },
  };

  if (existingIndex >= 0) {
    // Update existing entry
    extensions[existingIndex] = entry;
  } else {
    // Add new entry
    extensions.push(entry);
  }

  fs.writeFileSync(jsonPath, JSON.stringify(extensions), 'utf8');
}

/**
 * Install all known AI extensions.
 */
export function installAllAiExtensions(): InstallResult[] {
  const results: InstallResult[] = [];

  for (const extId of AI_EXTENSIONS) {
    results.push(installExtension(extId));
  }

  return results;
}

/**
 * Get the installation status of all known AI extensions.
 */
export function getInstallationStatus(): Array<{ extensionId: string; installed: boolean; dirName?: string; symlinked?: boolean }> {
  const csExtPath = getCodeServerExtensionsPath();
  const vscExtPath = getVscodeServerExtensionsPath();

  return AI_EXTENSIONS.map(extId => {
    const dirName = findExtensionDir(csExtPath, extId);
    if (!dirName) {
      return { extensionId: extId, installed: false };
    }

    const vscDir = path.join(vscExtPath, dirName);
    const exists = fs.existsSync(vscDir);
    const symlinked = isSymlink(vscDir);

    return { extensionId: extId, installed: exists, dirName, symlinked };
  });
}
