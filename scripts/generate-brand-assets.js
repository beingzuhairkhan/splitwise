const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const root = path.resolve(__dirname, '..');
const brand = path.join(root, 'brand-kit');
const mobileAssets = path.join(root, 'apps', 'mobile', 'assets');
fs.mkdirSync(mobileAssets, { recursive: true });

async function render(source, destination, width, height = width) {
  const svg = fs.readFileSync(path.join(brand, source));
  await sharp(svg).resize(width, height).png().toFile(destination);
}

async function main() {
  await render('logo.svg', path.join(brand, 'logo-1024.png'), 1024);
  await render('logo.svg', path.join(brand, 'logo-512.png'), 512);
  await render('logo.svg', path.join(mobileAssets, 'icon.png'), 1024);
  await render('icon-foreground.svg', path.join(mobileAssets, 'adaptive-icon.png'), 1024);
  await render('splash.svg', path.join(mobileAssets, 'splash.png'), 1200, 2400);
}

main().catch((error) => {
  console.error(`Brand asset generation failed: ${error.message}`);
  process.exitCode = 1;
});
