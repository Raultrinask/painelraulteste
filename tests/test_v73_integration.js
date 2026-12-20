const fs = require('fs');
const path = require('path');

async function testAll() {
  console.log('--- 1. Testing preload.cjs channels ---');
  const rootDir = path.resolve(__dirname, '..');
  const preloadSrc = fs.readFileSync(path.resolve(rootDir, 'src/electron/preload.cjs'), 'utf8');
  const requiredChannels = [
    'components:list', 'components:install', 'components:verify',
    'system:full-diagnostic', 'system:security-audit',
    'terms:get', 'terms:record-acceptance', 'terms:get-history', 'terms:check-status',
    'backup:create-full', 'backup:list', 'backup:verify-integrity', 'backup:restore-item', 'backup:restore-full', 'backup:delete', 'backup:create-restore-point',
    'tweaks:compatibility-matrix'
  ];
  for (const ch of requiredChannels) {
    if (!preloadSrc.includes(`"${ch}"`)) {
      throw new Error(`Preload missing channel: ${ch}`);
    }
  }
  console.log('Preload channels verified:', requiredChannels.length);

  console.log('--- 2. Testing windowsComponents.cjs ---');
  const { detectInstalledComponents } = require(path.resolve(rootDir, 'src/electron/handlers/windowsComponents.cjs'));
  const comps = await detectInstalledComponents();
  console.log('Components detected:', comps.length, 'Installed:', comps.filter(c => c.isInstalled).map(c => c.id));

  console.log('--- 3. Testing systemSecurity.cjs ---');
  const { getSecurityAudit, getFullDiagnostic } = require(path.resolve(rootDir, 'src/electron/handlers/systemSecurity.cjs'));
  const audit = await getSecurityAudit();
  if (typeof audit.isAdmin !== 'boolean' || typeof audit.canProceed !== 'boolean') {
    throw new Error('getSecurityAudit() must return boolean isAdmin and canProceed');
  }
  console.log('Security audit checks:', audit.checks.map(c => `${c.id}=${c.status}`).join(', '), 'isAdmin:', audit.isAdmin, 'canProceed:', audit.canProceed);

  console.log('--- 4. Testing backupManager.cjs ---');
  const { listBackups } = require(path.resolve(rootDir, 'src/electron/handlers/backupManager.cjs'));
  const backups = await listBackups();
  console.log('Existing backups found:', backups.length);

  console.log('--- 5. Testing tweakCompatibility.cjs ---');
  const { evaluateTweakCompatibility } = require(path.resolve(rootDir, 'src/electron/handlers/tweakCompatibility.cjs'));
  const matrix = await evaluateTweakCompatibility();
  console.log('Compatibility matrix total tweaks:', matrix.tweaks.length, 'compatible:', matrix.compatibleCount);

  console.log('--- ALL BACKEND HANDLERS VERIFIED SUCCESSFULLY ---');
}

testAll().catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
