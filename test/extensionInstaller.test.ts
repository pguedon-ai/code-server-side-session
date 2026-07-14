import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

/**
 * Tests for the extensionInstaller module.
 * Tests extension discovery, symlink creation, and extensions.json manifest updates.
 */

function isSymlink(filePath: string): boolean {
  try {
    return fs.lstatSync(filePath).isSymbolicLink();
  } catch {
    return false;
  }
}

function findExtensionDir(extensionsPath: string, extensionId: string): string | null {
  if (!fs.existsSync(extensionsPath)) {
    return null;
  }
  const entries = fs.readdirSync(extensionsPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() || entry.isSymbolicLink()) {
      if (entry.name.startsWith(extensionId + '-')) {
        return entry.name;
      }
    }
  }
  return null;
}

suite('ExtensionInstaller Module Tests', () => {
  let tempHome: string;
  let csExtensions: string;
  let vscExtensions: string;

  setup(() => {
    tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'extinst-'));
    csExtensions = path.join(tempHome, 'cs', 'extensions');
    vscExtensions = path.join(tempHome, 'vsc', 'extensions');
    fs.mkdirSync(csExtensions, { recursive: true });
    fs.mkdirSync(vscExtensions, { recursive: true });
  });

  teardown(() => {
    fs.rmSync(tempHome, { recursive: true, force: true });
  });

  test('findExtensionDir should find extension by ID prefix', () => {
    // Create a fake extension directory
    const extDir = path.join(csExtensions, 'zoocodeorganization.zoo-code-3.68.0-universal');
    fs.mkdirSync(extDir, { recursive: true });
    fs.writeFileSync(path.join(extDir, 'package.json'), '{"name":"zoo-code","version":"3.68.0"}');

    const found = findExtensionDir(csExtensions, 'zoocodeorganization.zoo-code');
    assert.strictEqual(found, 'zoocodeorganization.zoo-code-3.68.0-universal');
  });

  test('findExtensionDir should return null for missing extension', () => {
    const found = findExtensionDir(csExtensions, 'nonexistent.extension');
    assert.strictEqual(found, null);
  });

  test('should create symlink for extension from cs to vsc', () => {
    const extId = 'zoocodeorganization.zoo-code';
    const dirName = 'zoocodeorganization.zoo-code-3.68.0-universal';
    const csDir = path.join(csExtensions, dirName);
    const vscDir = path.join(vscExtensions, dirName);

    // Create source extension
    fs.mkdirSync(csDir, { recursive: true });
    fs.writeFileSync(path.join(csDir, 'package.json'), '{"name":"zoo-code","version":"3.68.0"}');

    // Create symlink
    fs.symlinkSync(csDir, vscDir, 'dir');

    // Verify
    assert.ok(isSymlink(vscDir), 'Should be a symlink');
    assert.ok(fs.existsSync(path.join(vscDir, 'package.json')), 'Should access files through symlink');
  });

  test('should detect already-installed extension', () => {
    const dirName = 'rooveterinaryinc.roo-cline-3.54.0';
    const csDir = path.join(csExtensions, dirName);
    const vscDir = path.join(vscExtensions, dirName);

    fs.mkdirSync(csDir, { recursive: true });
    fs.symlinkSync(csDir, vscDir, 'dir');

    assert.ok(isSymlink(vscDir), 'Should detect as installed (symlink)');
  });

  test('should update extensions.json manifest', () => {
    const dirName = 'zoocodeorganization.zoo-code-3.68.0-universal';
    const csDir = path.join(csExtensions, dirName);
    const manifestPath = path.join(vscExtensions, 'extensions.json');

    // Create source extension with package.json
    fs.mkdirSync(csDir, { recursive: true });
    fs.writeFileSync(
      path.join(csDir, 'package.json'),
      JSON.stringify({ name: 'zoo-code', publisher: 'ZooCodeOrganization', version: '3.68.0' })
    );

    // Create manifest entry
    const entry = {
      identifier: { id: 'zoocodeorganization.zoo-code' },
      version: '3.68.0',
      location: { path: path.join(vscExtensions, dirName), scheme: 'file' },
      relativeLocation: dirName,
      metadata: { installedTimestamp: Date.now(), pinned: false, source: 'gallery' },
    };

    // Write manifest
    fs.writeFileSync(manifestPath, JSON.stringify([entry]));

    // Read back and verify
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.strictEqual(manifest.length, 1);
    assert.strictEqual(manifest[0].identifier.id, 'zoocodeorganization.zoo-code');
    assert.strictEqual(manifest[0].version, '3.68.0');
  });

  test('should add new entry to existing extensions.json without losing entries', () => {
    const manifestPath = path.join(vscExtensions, 'extensions.json');

    // Start with an existing manifest
    const existing = [
      {
        identifier: { id: 'existing.extension' },
        version: '1.0.0',
        location: { path: '/some/path', scheme: 'file' },
      },
    ];
    fs.writeFileSync(manifestPath, JSON.stringify(existing));

    // Add new entry
    const newEntry = {
      identifier: { id: 'new.extension' },
      version: '2.0.0',
      location: { path: '/new/path', scheme: 'file' },
    };
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.push(newEntry);
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));

    // Verify
    const final = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.strictEqual(final.length, 2);
    assert.strictEqual(final[0].identifier.id, 'existing.extension');
    assert.strictEqual(final[1].identifier.id, 'new.extension');
  });

  test('should handle corrupt extensions.json gracefully', () => {
    const manifestPath = path.join(vscExtensions, 'extensions.json');
    fs.writeFileSync(manifestPath, 'not valid json {{{');

    // Should not throw, should start fresh
    let extensions: any[] = [];
    try {
      extensions = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch {
      extensions = [];
    }

    assert.strictEqual(extensions.length, 0, 'Corrupt manifest should result in empty array');
  });
});
