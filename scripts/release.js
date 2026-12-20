// Builds the Windows installer and publishes it as a GitHub release.
// Usage: npm run release            (uses the version in package.json)
//        npm run release -- patch   (bumps 1.0.0 -> 1.0.1 first; also: minor, major)
// Needs the GitHub CLI logged in (gh auth login); its token is passed to electron-builder.
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkgPath = path.join(root, 'package.json');
const bump = process.argv[2];

if (bump) {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const [ma, mi, pa] = pkg.version.split('.').map(Number);
  pkg.version = bump === 'major' ? `${ma + 1}.0.0` : bump === 'minor' ? `${ma}.${mi + 1}.0` : `${ma}.${mi}.${pa + 1}`;
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log(`version -> ${pkg.version}`);
}

const { version } = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const token = execSync('gh auth token', { encoding: 'utf8' }).trim();
execSync('node scripts/test-stitch.js', { cwd: root, stdio: 'inherit' });
execSync('node scripts/test-redact.js', { cwd: root, stdio: 'inherit' });
const publish = () => execSync('npx electron-builder --win nsis --publish always', {
  cwd: root, stdio: 'inherit', env: { ...process.env, GH_TOKEN: token },
});
try {
  publish();
} catch {
  // uploads of the ~100 MB installer occasionally fail half-way; already uploaded files are overwritten
  console.log('\nPublish failed, retrying once…');
  publish();
}
const assets = execSync(`gh release view v${version} --json assets --jq "[.assets[].name] | join(\\",\\")"`, { cwd: root, encoding: 'utf8' }).trim();
for (const need of ['latest.yml', `Kadraj-Setup-${version}.exe`]) {
  if (!assets.split(',').includes(need)) throw new Error(`Release is missing ${need} (has: ${assets})`);
}
console.log(`\nPublished Kadraj ${version}: https://github.com/ozyalemdar/kadraj/releases/tag/v${version}`);
