// Pocket Garden — entrypoint for the make.fun gardening bounty.
//
// What this file does, in three steps:
//   1. Copy the playable game (game/) and its screenshots (screenshots/) from
//      next to this file into the output folder.
//   2. Ask the vendored make.fun library to summarise that output folder into
//      a dossier — the JSON the judges read.
//   3. Write the dossier out as dossier.json.
//
// The game itself is plain static files: open game/index.html in a desktop
// browser and it plays offline, no network requests, no build step.
//
// Run it locally like this:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Without MAKEFUN_OUTPUT_DIR it writes to /output, the grader's folder.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

// --- where things live -------------------------------------------------------

// The folder this file sits in (the repo root), worked out from its own URL.
const repoRoot = dirname(fileURLToPath(import.meta.url));

// Where the finished bundle goes: the env var when set, /output otherwise.
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// --- the limits the dossier builder enforces --------------------------------
//
// These mirror the scorer's gates, so a local run refuses exactly what the
// grader would refuse instead of silently handing in a bad entry:
//   * dossier text is capped at 160 KiB,
//   * at most 4 screenshots, each at most 256 KiB,
//   * game/ holds at most 993 files totalling at most 48 MiB, and no path
//     inside it may run longer than 1000 bytes.
const KiB = 1024;
const MiB = KiB * KiB;

const dossierLimits: DossierCaps = {
  text_max_bytes: 160 * KiB,
  screenshots: { max: 4, max_bytes: 256 * KiB },
  game_max_files: 993,
  game_max_bytes: 48 * MiB,
  game_path_max_bytes: 1000,
};

// --- step 1: stage the game and its screenshots ------------------------------

mkdirSync(outputDir, { recursive: true });
cpSync(join(repoRoot, 'game'), join(outputDir, 'game'), { recursive: true });

const shotsOut = join(outputDir, 'screenshots');
mkdirSync(shotsOut, { recursive: true });
if (existsSync(join(repoRoot, 'screenshots'))) {
  cpSync(join(repoRoot, 'screenshots'), shotsOut, { recursive: true });
}

// --- step 2 + 3: build the dossier and write it out --------------------------

try {
  const dossier = buildDossier(outputDir, dossierLimits);
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
} catch (problem) {
  if (!(problem instanceof DossierError)) throw problem;
  // The builder refused the entry (too many screenshots, a file too big,
  // game/ too large, ...). Say so plainly and fail loudly: a bad entry must
  // never look like a successful build.
  console.error(`dossier refused: ${problem.message}`);
  console.error(
    'Check the caps above — usually a screenshot over 256 KiB, more than 4 of them, ' +
      'or game/ past 993 files / 48 MiB — then fix the files and run again.',
  );
  process.exitCode = 1;
}
