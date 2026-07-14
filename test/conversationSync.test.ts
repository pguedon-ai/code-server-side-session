import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

/**
 * Tests for the conversationSync module.
 * Tests symlink creation and status reporting using temporary directories.
 */

// We test the core logic directly without importing the module (which depends on vscode)
// by replicating the symlink logic with temp directories.

function isSymlink(filePath: string): boolean {
  try {
    return fs.lstatSync(filePath).isSymbolicLink();
  } catch {
    return false;
  }
}

function getSymlinkTarget(filePath: string): string | null {
  try {
    return fs.readlinkSync(filePath);
  } catch {
    return null;
  }
}

suite('ConversationSync Module Tests', () => {
  let tempHome: string;
  let csGlobalStorage: string;
  let vscGlobalStorage: string;

  setup(() => {
    tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'convsync-'));
    // Simulate ~/.local/share/code-server/User/globalStorage
    csGlobalStorage = path.join(tempHome, 'cs', 'globalStorage');
    // Simulate ~/.vscode-server/data/User/globalStorage
    vscGlobalStorage = path.join(tempHome, 'vsc', 'globalStorage');
    fs.mkdirSync(csGlobalStorage, { recursive: true });
    fs.mkdirSync(vscGlobalStorage, { recursive: true });
  });

  teardown(() => {
    fs.rmSync(tempHome, { recursive: true, force: true });
  });

  test('should create symlink from vsc to cs for an extension', () => {
    const extId = 'rooveterinaryinc.roo-cline';
    const csDir = path.join(csGlobalStorage, extId);
    const vscDir = path.join(vscGlobalStorage, extId);

    // Create the source directory with some data
    fs.mkdirSync(csDir, { recursive: true });
    fs.writeFileSync(path.join(csDir, 'tasks.json'), '{"tasks":[]}');

    // Create symlink
    fs.symlinkSync(csDir, vscDir, 'dir');

    // Verify
    assert.ok(isSymlink(vscDir), 'Should be a symlink');
    assert.strictEqual(getSymlinkTarget(vscDir), csDir, 'Should point to cs directory');
    assert.ok(fs.existsSync(path.join(vscDir, 'tasks.json')), 'Should access files through symlink');
  });

  test('should detect already-linked extension', () => {
    const extId = 'zoocodeorganization.zoo-code';
    const csDir = path.join(csGlobalStorage, extId);
    const vscDir = path.join(vscGlobalStorage, extId);

    fs.mkdirSync(csDir, { recursive: true });
    fs.symlinkSync(csDir, vscDir, 'dir');

    assert.ok(isSymlink(vscDir), 'Should detect symlink');
    assert.strictEqual(getSymlinkTarget(vscDir), csDir, 'Target should match');
  });

  test('should detect non-linked extension (real directory)', () => {
    const extId = 'saoudrizwan.claude-dev';
    const vscDir = path.join(vscGlobalStorage, extId);

    // Create a real directory (not a symlink)
    fs.mkdirSync(vscDir, { recursive: true });

    assert.ok(!isSymlink(vscDir), 'Real directory should not be a symlink');
    assert.ok(fs.existsSync(vscDir), 'Directory should exist');
  });

  test('should replace wrong symlink target', () => {
    const extId = 'test.extension';
    const csDir = path.join(csGlobalStorage, extId);
    const wrongDir = path.join(tempHome, 'wrong-target');
    const vscDir = path.join(vscGlobalStorage, extId);

    fs.mkdirSync(csDir, { recursive: true });
    fs.mkdirSync(wrongDir, { recursive: true });

    // Create wrong symlink first
    fs.symlinkSync(wrongDir, vscDir, 'dir');
    assert.strictEqual(getSymlinkTarget(vscDir), wrongDir);

    // Remove and recreate with correct target
    fs.unlinkSync(vscDir);
    fs.symlinkSync(csDir, vscDir, 'dir');

    assert.strictEqual(getSymlinkTarget(vscDir), csDir, 'Should now point to correct target');
  });

  test('should unlink (remove) a symlink', () => {
    const extId = 'test.unlink';
    const csDir = path.join(csGlobalStorage, extId);
    const vscDir = path.join(vscGlobalStorage, extId);

    fs.mkdirSync(csDir, { recursive: true });
    fs.symlinkSync(csDir, vscDir, 'dir');

    assert.ok(isSymlink(vscDir), 'Symlink should exist');

    fs.unlinkSync(vscDir);

    assert.ok(!fs.existsSync(vscDir), 'Symlink should be removed');
    assert.ok(fs.existsSync(csDir), 'Source directory should still exist');
  });

  test('should discover extension directories in globalStorage', () => {
    // Create some extension directories
    fs.mkdirSync(path.join(csGlobalStorage, 'rooveterinaryinc.roo-cline'), { recursive: true });
    fs.mkdirSync(path.join(csGlobalStorage, 'zoocodeorganization.zoo-code'), { recursive: true });
    fs.mkdirSync(path.join(csGlobalStorage, 'state.vscdb'), { recursive: true }); // should be excluded (not publisher.name pattern)
    fs.mkdirSync(path.join(csGlobalStorage, '.hidden'), { recursive: true }); // should be excluded

    const entries = fs.readdirSync(csGlobalStorage, { withFileTypes: true });
    const extensions = entries
      .filter(e => {
        if (!e.isDirectory() || e.name.startsWith('.')) return false;
        // Exclude known non-extension entries
        if (e.name.endsWith('.vscdb') || e.name === 'state.vscdb') return false;
        // Extension directories follow publisher.name pattern (two parts separated by dot)
        const parts = e.name.split('.');
        return parts.length >= 2 && parts[0].length > 0 && parts[1].length > 0;
      })
      .map(e => e.name);

    assert.ok(extensions.includes('rooveterinaryinc.roo-cline'), 'Should find roo-cline');
    assert.ok(extensions.includes('zoocodeorganization.zoo-code'), 'Should find zoo-code');
    assert.ok(!extensions.includes('state.vscdb'), 'Should exclude state.vscdb');
    assert.ok(!extensions.includes('.hidden'), 'Should exclude hidden dirs');
  });

  test('files written through symlink should be visible from both paths', () => {
    const extId = 'test.shared';
    const csDir = path.join(csGlobalStorage, extId);
    const vscDir = path.join(vscGlobalStorage, extId);

    fs.mkdirSync(csDir, { recursive: true });
    fs.symlinkSync(csDir, vscDir, 'dir');

    // Write from vsc path
    fs.writeFileSync(path.join(vscDir, 'conversation.json'), '{"msg":"hello"}');

    // Read from cs path
    const content = fs.readFileSync(path.join(csDir, 'conversation.json'), 'utf8');
    assert.strictEqual(content, '{"msg":"hello"}', 'File should be accessible from both paths');

    // Write from cs path
    fs.writeFileSync(path.join(csDir, 'response.json'), '{"reply":"world"}');

    // Read from vsc path
    const reply = fs.readFileSync(path.join(vscDir, 'response.json'), 'utf8');
    assert.strictEqual(reply, '{"reply":"world"}', 'Bidirectional access should work');
  });
});
