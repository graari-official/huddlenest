// Fetches Microsoft Fluent Emoji (Color style) SVGs for Huddlenest.
// Usage (from the repo root):  node scripts/fetch-emoji.mjs [--force]
// Source: github.com/microsoft/fluentui-emoji (MIT). Every file is confirmed against
// its folder's metadata.json "unicode" field before being saved.
import { mkdir, readFile, writeFile, readdir, stat, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ---- Wanted codepoints (lower-case hex, no FE0F) with a guessed Fluent folder name ----
const WANTED = {
  // Educational set for picture cards (added 2026-11-21)
  '2601': 'Cloud', '2604': 'Comet', '2716': 'Multiply', '2744': 'Snowflake', '2795': 'Plus', '2796': 'Minus', '2797': 'Divide', '1fa90': 'Ringed planet', '1f30e': 'Globe showing americas', '1f30f': 'Globe showing asia-australia', '1f311': 'New moon', '1f315': 'Full moon', '1f30b': 'Volcano', '26f0': 'Mountain', '1f3d4': 'Snow-capped mountain', '1f30a': 'Water wave', '1f4a7': 'Droplet', '1f327': 'Cloud with rain', '26c8': 'Cloud with lightning and rain', '1f32a': 'Tornado', '1f321': 'Thermometer', '1f9ca': 'Ice', '1f4a8': 'Dashing away', '26a1': 'High voltage', '1f6f0': 'Satellite', '1f52d': 'Telescope', '1f31e': 'Sun with face', '1f9f2': 'Magnet', '1f50b': 'Battery', '1f4a1': 'Light bulb', '1f52c': 'Microscope', '1f9ea': 'Test tube', '1f9ec': 'Dna', '1f9a0': 'Microbe', '1f9e0': 'Brain', '1fac0': 'Anatomical heart', '1fac1': 'Lungs', '1f9b4': 'Bone', '1f9b7': 'Tooth', '1f441': 'Eye', '1f442': 'Ear', '1f443': 'Nose', '1f445': 'Tongue', '1f590': 'Hand with fingers splayed', '1f333': 'Deciduous tree', '1f332': 'Evergreen tree', '1f335': 'Cactus', '1f337': 'Tulip', '1f338': 'Cherry blossom', '1f342': 'Fallen leaf', '1f343': 'Leaf fluttering in wind', '1f33e': 'Sheaf of rice', '1fab4': 'Potted plant', '1f330': 'Chestnut', '1fab5': 'Wood', '1fab8': 'Coral', '1f95a': 'Egg', '1f423': 'Hatching chick', '1f424': 'Baby chick', '1f41b': 'Bug', '1f41c': 'Ant', '1f577': 'Spider', '1f40d': 'Snake', '1f98e': 'Lizard', '1f995': 'Sauropod', '1f40b': 'Whale', '1f988': 'Shark', '1f420': 'Tropical fish', '1f418': 'Elephant', '1f992': 'Giraffe', '1f993': 'Zebra', '1f98d': 'Gorilla', '1f42d': 'Mouse face', '1f407': 'Rabbit', '1f404': 'Cow', '1f416': 'Pig', '1f414': 'Chicken', '1f40e': 'Horse', '1f41f': 'Fish', '1f986': 'Duck', '1f41e': 'Lady beetle', '1f43e': 'Paw prints', '1f34e': 'Red apple', '1f34c': 'Banana', '1f34a': 'Tangerine', '1f347': 'Grapes', '1f349': 'Watermelon', '1f966': 'Broccoli', '1f955': 'Carrot', '1f35e': 'Bread', '1f9c0': 'Cheese wedge', '1f95b': 'Glass of milk', '1f36b': 'Chocolate bar', '1f370': 'Shortcake', '1f967': 'Pie', '1f36d': 'Lollipop', '1f95e': 'Pancakes', '1f34b': 'Lemon', '1f4cf': 'Straight ruler', '1f4d0': 'Triangular ruler', '1f9ee': 'Abacus', '1f522': 'Input numbers', '1f7f0': 'Heavy equals sign', '1f4ca': 'Bar chart', '1f4c8': 'Chart increasing', '23f0': 'Alarm clock', '231b': 'Hourglass done', '270f': 'Pencil', '1f58d': 'Crayon', '1f4d5': 'Closed book', '1f520': 'Input latin uppercase', '1f3eb': 'School', '1f5fa': 'World map', '1f9ed': 'Compass', '1f3db': 'Classical building', '1f3f0': 'Castle', '1f5fd': 'Statue of liberty', '1f5fc': 'Tokyo tower', '1f4dc': 'Scroll', '1f3fa': 'Amphora', '1f451': 'Crown', '1f682': 'Locomotive', '1f6a2': 'Ship', '1f681': 'Helicopter', '1f6f8': 'Flying saucer', '1f3b5': 'Musical note', '1f941': 'Drum', '1f3bb': 'Violin', '1f476': 'Baby', '1f9d2': 'Child', '1f9d1': 'Person', '1f9d3': 'Older person', '1f499': 'Blue heart', '1f49c': 'Purple heart', '1f7e5': 'Red square', '1f7e6': 'Blue square', '1f7e2': 'Green circle', '1f7e1': 'Yellow circle', '1f53a': 'Red triangle pointed up', '1f537': 'Large blue diamond',
  '1f50c': 'Electric plug', '1f4cd': 'Round pushpin', '1f319': 'Crescent moon', '1f98a': 'Fox',
  // Kids' "Learn something" cards on Today (added 2026-11-25)
  '1f386': 'Fireworks', '1f6e3': 'Motorway', '1f3a4': 'Microphone', '1f4de': 'Telephone receiver', '1f3ad': 'Performing arts', '1f983': 'Turkey', '1f3a1': 'Ferris wheel',
  '1f5d3': 'Spiral calendar', '1f4ec': 'Open mailbox with raised flag', '2728': 'Sparkles',
  '1f389': 'Party popper', '1f33f': 'Herb', '1f525': 'Fire', '2b50': 'Star', '1f43b': 'Bear',
  '1f43c': 'Panda', '1f981': 'Lion', '1f42f': 'Tiger face', '1f428': 'Koala', '1f438': 'Frog',
  '1f419': 'Octopus', '1f984': 'Unicorn', '1f41d': 'Honeybee', '1f98b': 'Butterfly',
  '1f422': 'Turtle', '1f996': 'T-Rex', '1f42c': 'Dolphin', '1f989': 'Owl', '1f427': 'Penguin',
  '1f680': 'Rocket', '26bd': 'Soccer ball', '1f3a8': 'Artist palette', '1f3b8': 'Guitar',
  '1f308': 'Rainbow', '1f33b': 'Sunflower', '1f353': 'Strawberry', '1f6cf': 'Bed',
  '1f9f9': 'Broom', '1f37d': 'Fork and knife with plate', '1f431': 'Cat face', '1f436': 'Dog face',
  '1faa5': 'Toothbrush', '1f4da': 'Books', '1f392': 'Backpack', '1f9fa': 'Basket',
  '1f5d1': 'Wastebasket', '1f331': 'Seedling', '1f9f8': 'Teddy bear', '1f6bf': 'Shower',
  '1f3b9': 'Musical keyboard', '1f45f': 'Running shoe', '1f3ac': 'Clapper board',
  '1f366': 'Soft ice cream', '1f3ae': 'Video game', '1f355': 'Pizza', '1f4f1': 'Mobile phone',
  '1f6dd': 'Playground slide', '1f381': 'Wrapped gift', '1f9c1': 'Cupcake',
  '1f3a2': 'Roller coaster', '1f4b5': 'Dollar banknote', '1f4d6': 'Open book',
  '1f6f9': 'Skateboard', '1f6d2': 'Shopping cart', '2705': 'Check mark button', '1f3d5': 'Camping',
  '1f382': 'Birthday cake', '1f9f3': 'Luggage', '1f6e0': 'Hammer and wrench', '1f4dd': 'Memo',
  '1f3e0': 'House', '2764': 'Red heart', '1f44d': 'Thumbs up', '1f602': 'Face with tears of joy',
  '1f62e': 'Face with open mouth', '1f64f': 'Folded hands', '1f4ac': 'Speech balloon',
  '1f388': 'Balloon', '23f3': 'Hourglass not done', '1f3b3': 'Bowling',
  '1f3d6': 'Beach with umbrella', '2600': 'Sun', '1f39f': 'Admission tickets',
  '1f464': 'Bust in silhouette',
  // extras
  '1f408': 'Cat', '1f415': 'Dog', '1f9fd': 'Sponge', '1f9fc': 'Soap', '1f455': 'T-shirt',
  '1f957': 'Green salad', '1f4aa': 'Flexed biceps', '1f3c6': 'Trophy', '1f947': '1st place medal',
  '1f31f': 'Glowing star', '1f4af': 'Hundred points', '1f973': 'Partying face',
  '1f60a': 'Smiling face with smiling eyes', '1f60e': 'Smiling face with sunglasses',
  '1f916': 'Robot', '1f47e': 'Alien monster', '1f432': 'Dragon face', '1f985': 'Eagle',
  '1f994': 'Hedgehog', '1f40c': 'Snail', '1f344': 'Mushroom', '1f30d': 'Globe showing Europe-Africa',
  '1f6b2': 'Bicycle', '1f3c0': 'Basketball', '1f3be': 'Tennis', '1f3ca': 'Person swimming',
  '1fa81': 'Kite', '1f3af': 'Bullseye', '1f9e9': 'Puzzle piece', '1f4fa': 'Television',
  '1f37f': 'Popcorn', '1f369': 'Doughnut', '1f36a': 'Cookie', '1f354': 'Hamburger',
  '1f9c3': 'Beverage box', '1f697': 'Automobile', '2708': 'Airplane', '1f3e1': 'House with garden',
  '1f514': 'Bell', '1f4c5': 'Calendar', '1f4cc': 'Pushpin', '1f9e1': 'Orange heart',
  '1f49a': 'Green heart',
};
// ---------------------------------------------------------------------------------

const REPO = 'microsoft/fluentui-emoji';
const UA = { 'User-Agent': 'huddlenest-emoji-fetch' };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'web', 'public', 'emoji');
const manifestPath = path.join(root, 'web', 'src', 'emoji-manifest.ts');
const force = process.argv.includes('--force');

const rawUrl = (p) =>
  `https://raw.githubusercontent.com/${REPO}/main/${p.split('/').map(encodeURIComponent).join('/')}`;

async function getText(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
}

const normUnicode = (u) =>
  String(u).toLowerCase().split(/\s+/).filter((x) => x && x !== 'fe0f').join('-');

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const item = items[i++]; await fn(item); }
  }));
}

function unsafeReason(svg) {
  if (/<script/i.test(svg)) return '<script';
  if (/\son[a-z]+\s*=/i.test(svg)) return 'on* attribute';
  if (/javascript:/i.test(svg)) return 'javascript:';
  if (/<foreignObject/i.test(svg)) return '<foreignObject';
  return null;
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const keys = Object.keys(WANTED);
  const todo = keys.filter((k) => force || !existsSync(path.join(outDir, `${k}.svg`)));
  const report = { saved: [], failed: [], rejected: [], skipped: keys.length - todo.length, mapping: {} };
  console.log(`${keys.length} wanted, ${report.skipped} already present, ${todo.length} to fetch${force ? ' (--force)' : ''}`);

  if (todo.length) {
    console.log('Fetching repo tree...');
    const tree = JSON.parse(await getText(`https://api.github.com/repos/${REPO}/git/trees/main?recursive=1`));
    if (tree.truncated) throw new Error('Repo tree is truncated; aborting');
    // folder -> { svg path }
    const folders = new Map();
    for (const { path: p, type } of tree.tree) {
      if (type !== 'blob' || !p.startsWith('assets/') || !p.endsWith('.svg')) continue;
      const parts = p.split('/');
      const name = parts[1];
      const isColor = parts.length === 4 && parts[2] === 'Color' && parts[3].endsWith('_color.svg');
      const isDefault = parts.length === 5 && parts[2] === 'Default' && parts[3] === 'Color' && parts[4].endsWith('_color_default.svg');
      if (isColor || isDefault) folders.set(name, p);
    }
    const lowerIndex = new Map([...folders.keys()].map((f) => [f.toLowerCase(), f]));
    console.log(`Tree OK: ${folders.size} folders with Color SVGs`);

    const metaCache = new Map();
    const unicodeOf = async (folder) => {
      if (!metaCache.has(folder)) {
        try {
          const m = JSON.parse(await getText(rawUrl(`assets/${folder}/metadata.json`)));
          metaCache.set(folder, normUnicode(m.unicode));
        } catch { metaCache.set(folder, null); }
      }
      return metaCache.get(folder);
    };

    const confirmed = new Map(); // key -> folder
    // Pass 1: confirm guesses
    await pool(todo, 4, async (k) => {
      const folder = lowerIndex.get(WANTED[k].toLowerCase());
      if (folder && (await unicodeOf(folder)) === k) confirmed.set(k, folder);
    });
    // Pass 2: full metadata scan only for unresolved keys
    const missing = todo.filter((k) => !confirmed.has(k));
    if (missing.length) {
      console.log(`${missing.length} guesses unconfirmed (${missing.join(' ')}); scanning all metadata...`);
      const all = [...folders.keys()].filter((f) => !metaCache.has(f));
      await pool(all, 8, unicodeOf);
      for (const k of missing) {
        const hits = [...folders.keys()].filter((f) => metaCache.get(f) === k);
        if (hits.length === 1) confirmed.set(k, hits[0]);
        else if (hits.length > 1) report.failed.push(`${k} (ambiguous: ${hits.join(', ')})`);
      }
    }

    // Download
    await pool(todo, 4, async (k) => {
      const folder = confirmed.get(k);
      if (!folder) { if (!report.failed.some((f) => f.startsWith(k))) report.failed.push(`${k} (no confirmed Fluent match)`); return; }
      try {
        const svg = await getText(rawUrl(folders.get(folder)));
        if (!/<svg[\s>]/i.test(svg)) { report.failed.push(`${k} (${folder}: not an SVG)`); return; }
        const bad = unsafeReason(svg);
        if (bad) { report.rejected.push(`${k} (${folder}: ${bad})`); return; }
        await writeFile(path.join(outDir, `${k}.svg`), svg);
        report.saved.push(k);
        report.mapping[k] = folder;
        console.log(`  saved ${k}.svg  <-  ${folder}`);
      } catch (e) { report.failed.push(`${k} (${folder}: ${e.message})`); }
    });
  }

  // Licence
  const licPath = path.join(outDir, 'LICENSE.txt');
  if (force || !existsSync(licPath)) {
    const lic = await getText(`https://raw.githubusercontent.com/${REPO}/main/LICENSE`);
    await writeFile(licPath, `Emoji artwork in this folder is from microsoft/fluentui-emoji (Color style).\n\n${lic}`);
    console.log('Saved LICENSE.txt');
  }

  // Manifest from files actually present
  const present = (await readdir(outDir)).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)).sort();
  const body = present.map((k) => `  '${k}',`).join('\n');
  await writeFile(manifestPath,
    `// Generated by scripts/fetch-emoji.mjs \u2014 do not edit.\nexport const EMOJI_FILES = new Set<string>([\n${body}\n]);\n`);
  console.log(`Manifest: ${present.length} entries -> ${path.relative(root, manifestPath)}`);

  let bytes = 0;
  for (const f of await readdir(outDir)) bytes += (await stat(path.join(outDir, f))).size;
  console.log(`\nSaved now: ${report.saved.length}, previously present: ${report.skipped}`);
  console.log(`Failed/unconfirmed (${report.failed.length}): ${report.failed.join('; ') || 'none'}`);
  console.log(`Rejected for safety (${report.rejected.length}): ${report.rejected.join('; ') || 'none'}`);
  console.log(`Total size of ${path.relative(root, outDir)}: ${(bytes / 1024).toFixed(1)} KiB`);
  if (process.argv.includes('--map')) console.log(JSON.stringify(report.mapping, null, 1));
}

main().catch((e) => { console.error(e); process.exit(1); });
