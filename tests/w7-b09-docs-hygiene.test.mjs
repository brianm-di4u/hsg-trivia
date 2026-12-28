// WF-7 Wave 7 Batch W7-B09 regression test for W6-S6-05:
// Verifies root .gitkeep is removed/untracked, MECHANICS.md module paths and build commands
// match the live repository structure, REPORT.md distinguishes the archival 2026-10-29
// visual-pass snapshot from current counts, and art-src/art.json pilot names stay intact.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const tests = [
  {
    name: 'W6-S6-05 [node]: root .gitkeep placeholder is removed and untracked',
    node: true,
    run(t) {
      assert.equal(fs.existsSync(path.join(REPO, '.gitkeep')), false, 'root .gitkeep must not exist on disk');
      const ls = spawnSync('git', ['-C', REPO, 'ls-files', '--', '.gitkeep'], { encoding: 'utf8' });
      assert.equal(ls.status, 0, `git ls-files failed: ${ls.stderr}`);
      assert.equal(ls.stdout.trim(), '', `root .gitkeep must not be tracked in git (got: ${ls.stdout.trim()})`);
      t.log('root .gitkeep absent on disk and untracked in git');
    },
  },
  {
    name: 'W6-S6-05 [node]: MECHANICS.md module paths and build commands match current repo',
    node: true,
    run(t) {
      const md = fs.readFileSync(path.join(REPO, 'MECHANICS.md'), 'utf8');

      // Removed / legacy consolidated module references and monorepo build path must be gone.
      assert.doesNotMatch(md, /\btrail\.js\b/, 'MECHANICS.md must not reference removed src/js/trail.js');
      assert.doesNotMatch(md, /\bai\.js\b/, 'MECHANICS.md must not reference removed src/js/ai.js');
      assert.doesNotMatch(md, /inline\.mjs\s+games\/trivia/, 'MECHANICS.md must not cite old monorepo path games/trivia');
      assert.doesNotMatch(md, /\beraSelect\b/, 'MECHANICS.md must not cite nonexistent scene id eraSelect');

      // Every referenced repo file path in MECHANICS.md must exist on disk.
      const pathRe = /\b((?:src\/(?:index\.html|js\/[a-z0-9_-]+\.js|styles\/[a-z0-9_-]+\.css)|data\/[a-z0-9_-]+\.json|assets\/[a-z0-9_-]+\.json|tools\/[a-z0-9_/-]+\.(?:mjs|py)|shared\/[a-z0-9_/-]+\.mjs))\b/g;
      const refs = [...new Set([...md.matchAll(pathRe)].map((m) => m[1]))];
      assert.ok(refs.length >= 20, `expected at least 20 concrete file references in MECHANICS.md, got ${refs.length}`);
      const missing = refs.filter((rel) => !fs.existsSync(path.join(REPO, rel)));
      assert.deepEqual(missing, [], `every referenced path in MECHANICS.md must exist (missing: ${missing.join(', ')})`);

      // Every real src/js/*.js and src/styles/*.css module on disk must be documented in MECHANICS.md.
      const realJs = fs.readdirSync(path.join(REPO, 'src', 'js')).filter((f) => f.endsWith('.js')).sort();
      const missingJs = realJs.filter((f) => !md.includes(`src/js/${f}`));
      assert.deepEqual(missingJs, [], `MECHANICS.md must document all src/js/*.js modules (missing: ${missingJs.join(', ')})`);

      const realCss = fs.readdirSync(path.join(REPO, 'src', 'styles')).filter((f) => f.endsWith('.css')).sort();
      const missingCss = realCss.filter((f) => !md.includes(`src/styles/${f}`));
      assert.deepEqual(missingCss, [], `MECHANICS.md must document all src/styles/*.css files (missing: ${missingCss.join(', ')})`);

      // Current npm build and verification scripts must be documented and match package.json.
      const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
      for (const script of ['build', 'build:check', 'check:file-url', 'sim']) {
        assert.equal(typeof pkg.scripts?.[script], 'string', `package.json defines ${script}`);
        assert.ok(md.includes(`npm run ${script}`), `MECHANICS.md documents npm run ${script}`);
      }

      // AI accuracy table matches live AI_ACC in src/js/game.js.
      assert.match(md, /72%\s*\/\s*52%\s*\/\s*32%/, 'MECHANICS.md reflects live Easy AI_ACC (72% / 52% / 32%)');
      assert.match(md, /80%\s*\/\s*60%\s*\/\s*40%/, 'MECHANICS.md reflects live Medium AI_ACC (80% / 60% / 40%)');
      assert.match(md, /82%\s*\/\s*63%\s*\/\s*43%/, 'MECHANICS.md reflects live Hard AI_ACC (82% / 63% / 43%)');

      t.log(`verified ${refs.length} paths, ${realJs.length} JS modules, and ${realCss.length} CSS files in MECHANICS.md`);
    },
  },
  {
    name: 'W6-S6-05 [node]: REPORT.md distinguishes historical 2026-10-29 snapshot from current counts',
    node: true,
    run(t) {
      const md = fs.readFileSync(path.join(REPO, 'REPORT.md'), 'utf8');
      const header = md.split(/\r?\n/).slice(0, 25).join('\n');

      // Historical 2026-10-29 visual-pass metrics are explicitly labeled archival/historical.
      assert.match(header, /historical|archival/i, 'REPORT.md top header marks 2026-10-29 visual pass as historical/archival');
      assert.match(header, /2026-10-29/, 'REPORT.md retains the dated 2026-10-29 milestone context');
      assert.match(header, /Current (?:repository )?snapshot/i, 'REPORT.md header includes a distinct Current snapshot block');

      // Current snapshot matches live on-disk WebP and question counts and build/offline checks.
      const webpCount = fs.readdirSync(path.join(REPO, 'assets')).filter((f) => f.endsWith('.webp')).length;
      const manifestCount = Object.keys(JSON.parse(fs.readFileSync(path.join(REPO, 'assets', 'manifest.json'), 'utf8'))).length;
      assert.equal(webpCount, manifestCount, 'assets/*.webp count matches assets/manifest.json');
      const qCount = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'questions.json'), 'utf8')).questions.length;

      assert.ok(header.includes(`${webpCount} WebP`), `REPORT.md current snapshot states ${webpCount} WebP count`);
      assert.ok(header.includes(`${qCount} questions`), `REPORT.md current snapshot states ${qCount} questions count`);
      assert.ok(header.includes('npm run build:check'), 'REPORT.md current snapshot cites npm run build:check');
      assert.ok(header.includes('npm run check:file-url'), 'REPORT.md current snapshot cites npm run check:file-url');

      // Preserve LEGACY-CD-WF3-07: art-src/art.json pilot filenames remain untouched.
      const artJson = fs.readFileSync(path.join(REPO, 'art-src', 'art.json'), 'utf8');
      assert.ok(artJson.includes('pilot-stamp-row.png'), 'art-src/art.json preserves pilot-stamp-row.png');
      assert.ok(artJson.includes('pilot-row.png'), 'art-src/art.json preserves pilot-row.png');

      t.log(`verified REPORT.md archival/current split (${webpCount} WebPs, ${qCount} questions) and art-src/art.json intact`);
    },
  },
  {
    name: 'W6-S6-04 [node] report_current_snapshot_matches_built_html: REPORT.md current snapshot contains no stale hardcoded index.html byte count and guards against drift',
    node: true,
    run(t) {
      const md = fs.readFileSync(path.join(REPO, 'REPORT.md'), 'utf8');
      const lines = md.split(/\r?\n/).slice(0, 25);
      const snapLine = lines.find((l) => /Current (?:repository )?snapshot/i.test(l));
      assert.ok(snapLine, 'REPORT.md header must contain a Current repository snapshot line');

      const indexBytes = fs.statSync(path.join(REPO, 'index.html')).size;
      const indexMb = indexBytes / 1e6;

      // Split current snapshot on sentence boundaries so decimal MB literals (1.09 MB, ~1.1 MB, 4.44 MB) stay intact.
      const sentences = snapLine.split(/\.\s+(?=[A-Z])/).map((s) => s.trim());
      const sent = sentences.find((s) => s.includes('`index.html`'));
      assert.ok(sent, 'REPORT.md current snapshot must describe built index.html');

      // If an exact byte literal is present, it must match fs.statSync('index.html').size exactly;
      // otherwise an approximate MB figure (~1.1 MB) within 0.15 MB of disk size must defer exact checks to npm run build:check.
      const exactBytes = sent.match(/\b(\d[\d,]{4,})\s*B\b/);
      if (exactBytes) {
        const stated = Number(exactBytes[1].replace(/,/g, ''));
        assert.equal(stated, indexBytes,
          `REPORT.md current snapshot hardcodes stale index.html byte count (${stated} B vs ${indexBytes} B on disk)`);
      } else {
        const approxMb = sent.match(/~\s*(\d+(?:\.\d+)?)\s*MB\b/i);
        assert.ok(approxMb, `REPORT.md current snapshot index.html sentence must state an approximate size (~X.X MB) when omitting exact bytes (got: ${sent})`);
        const statedMb = Number(approxMb[1]);
        assert.ok(Math.abs(statedMb - indexMb) <= 0.15,
          `REPORT.md approximate index.html size (~${statedMb} MB) drifted beyond 0.15 MB of actual ${(indexMb).toFixed(2)} MB (${indexBytes} B)`);
        assert.ok(sent.includes('npm run build:check'),
          'REPORT.md current snapshot index.html sentence must defer exact byte verification to npm run build:check');
      }

      // Also guard any exact total assets/*.webp byte figure in the current snapshot against silent drift.
      const assetsSentence = sentences.find((s) => s.includes('`assets/`'));
      if (assetsSentence) {
        const assetsBytesMatch = assetsSentence.match(/\b(\d[\d,]{4,})\s*B\b/);
        if (assetsBytesMatch) {
          const statedAssetsBytes = Number(assetsBytesMatch[1].replace(/,/g, ''));
          const actualAssetsBytes = fs.readdirSync(path.join(REPO, 'assets'))
            .filter((f) => f.endsWith('.webp'))
            .reduce((s, f) => s + fs.statSync(path.join(REPO, 'assets', f)).size, 0);
          assert.equal(statedAssetsBytes, actualAssetsBytes,
            `REPORT.md current snapshot assets byte count (${statedAssetsBytes} B) must match disk (${actualAssetsBytes} B)`);
        }
      }

      t.log(`verified REPORT.md current snapshot byte-drift guard (index.html=${indexBytes} B / ${indexMb.toFixed(2)} MB): ${sent}`);
    },
  },
  {
    name: 'W6-S6-04 [node] prd_and_readme_match_live_jury_category_and_scripts: PRD.md Grand Jury matches live JURY_CAT (History) and README.md Develop block covers package.json release-gate scripts',
    node: true,
    run(t) {
      const gameSrc = fs.readFileSync(path.join(REPO, 'src', 'js', 'game.js'), 'utf8');
      const juryMatch = gameSrc.match(/export\s+const\s+JURY_CAT\s*=\s*['"]([^'"]+)['"]/);
      assert.ok(juryMatch, 'src/js/game.js must export JURY_CAT');
      const juryCat = juryMatch[1];
      assert.equal(juryCat, 'History', `expected live JURY_CAT to be History (got ${juryCat})`);

      const prd = fs.readFileSync(path.join(REPO, 'PRD.md'), 'utf8');
      const prdLines = prd.split(/\r?\n/);
      const juryLines = prdLines
        .map((line, i) => ({ lineNo: i + 1, line }))
        .filter(({ line }) => /Grand Jury/i.test(line));
      assert.ok(juryLines.length >= 2, `PRD.md must document Grand Jury in both spaces table and AC15 (found ${juryLines.length})`);

      const tableRow = juryLines.find(({ line }) => /\|\s*\*\*Grand Jury\*\*/i.test(line));
      const ac15 = juryLines.find(({ line }) => /AC15\b/i.test(line));
      assert.ok(tableRow, 'PRD.md must contain the Grand Jury space-effects table row');
      assert.ok(ac15, 'PRD.md must contain AC15 Grand Jury acceptance criterion');

      for (const { lineNo, line } of [tableRow, ac15]) {
        assert.match(line, new RegExp(`\\b${juryCat}\\b`), `PRD.md:${lineNo} must state ${juryCat} matching JURY_CAT (got: ${line})`);
        assert.doesNotMatch(line, /Legends/i, `PRD.md:${lineNo} must not cite Legends / Legends & Oddities for Grand Jury (got: ${line})`);
      }

      const readme = fs.readFileSync(path.join(REPO, 'README.md'), 'utf8');
      const devMatch = readme.match(/##\s+Develop\s*[\r\n]+```[^\r\n]*[\r\n]+([\s\S]*?)```/);
      assert.ok(devMatch, 'README.md must include a ## Develop fenced command block');
      const devBlock = devMatch[1];

      const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
      const scripts = Object.keys(pkg.scripts || {});
      for (const req of ['setup', 'build', 'build:check', 'check:file-url', 'test', 'sim']) {
        assert.equal(typeof pkg.scripts?.[req], 'string', `package.json defines script ${req}`);
        const cmdRe = req === 'test' ? /\bnpm\s+(?:run\s+)?test\b/ : new RegExp(`\\bnpm\\s+run\\s+${req.replace(/:/g, ':')}\\b`);
        assert.match(devBlock, cmdRe, `README.md ## Develop block must document ${req === 'test' ? 'npm test' : 'npm run ' + req}`);
      }
      for (const script of scripts) {
        const cmdRe = script === 'test' ? /\bnpm\s+(?:run\s+)?test\b/ : new RegExp(`\\bnpm\\s+run\\s+${script.replace(/:/g, ':')}\\b`);
        assert.match(devBlock, cmdRe, `README.md ## Develop block must cover every package.json script (${script})`);
      }

      t.log(`verified PRD.md Grand Jury (${juryLines.length} refs -> ${juryCat}) and README.md ## Develop covers all ${scripts.length} package.json scripts`);
    },
  },
];

