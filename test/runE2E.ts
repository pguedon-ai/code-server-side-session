import { downloadAndUnzipVSCode } from '@vscode/test-electron';
import * as path from 'path';

async function main() {
  try {
    // Download VS Code for testing (if not already cached)
    const vscodeExecutablePath = await downloadAndUnzipVSCode('stable');

    // The extension to test
    const extensionDevelopmentPath = path.resolve(__dirname, '..');

    // The test runner script
    const extensionTestsPath = path.resolve(__dirname, 'suite', 'index');

    // Run tests inside VS Code
    const { runTests } = await import('@vscode/test-electron');
    await runTests({
      vscodeExecutablePath,
      extensionDevelopmentPath,
      extensionTestsPath,
      launchArgs: ['--disable-extensions'],
    });

    console.log('E2E tests completed successfully.');
  } catch (err) {
    console.error('Failed to run E2E tests:', err);
    process.exit(1);
  }
}

main();
