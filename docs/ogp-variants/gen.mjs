// Builds the OGP variant pages (1200x630) and the comparison sheet.
import fs from 'node:fs';
import path from 'node:path';

const dir = path.dirname(new URL(import.meta.url).pathname);
const repo = process.argv[2];
const glyphs = JSON.parse(fs.readFileSync(path.join(dir, 'glyphs.json'), 'utf8'));
const icon = fs.readFileSync(path.join(repo, 'public/icon.svg'), 'utf8');
const logo = fs.readFileSync(path.join(repo, 'public/logo.svg'), 'utf8');

// Cube on a dark field: the icon's artwork without its tile; its strokes are the field's colour.
const cubeGroup = icon.match(/<g [\s\S]*?<\/g>/)[0];
const darkCube = (h) => `<svg viewBox="55 44 402 424" style="height:${h}px">${cubeGroup}</svg>`;
// Cube on a light field: the page logo, with its dark outline.
const lightCube = (h) => logo.replace(/<!--[\s\S]*?-->/, '').replace('<svg ', `<svg style="height:${h}px" `);

function trainer(h, color, tracking = 0.03) {
  const space = tracking * 1000;
  const at = (i) => glyphs[i].x + i * space;
  const left = at(0) + glyphs[0].left;
  const right = at(glyphs.length - 1) + glyphs[glyphs.length - 1].right;
  const w = (h * (right - left)) / 729;
  return `<svg viewBox="${left} 0 ${right - left} 729" style="height:${h}px;width:${w}px;overflow:visible" fill="${color}">${glyphs
    .map((g, i) => `<path transform="translate(${at(i)} 0)" d="${g.d}"/>`).join('')}</svg>`;
}

// The name as the header draws it: CFOP over Trainer, as tall as `h`.
const stack = (h, ink, sub) => `
  <div style="height:${h}px;display:flex;flex-direction:column;justify-content:space-between">
    <div style="font-size:${h * 0.82}px;line-height:1;font-weight:800;letter-spacing:-0.02em;color:${ink};text-box:trim-both cap alphabetic">CF<span style="color:#43bd89">O</span>P</div>
    <div style="align-self:center">${trainer(h * 0.29, sub)}</div>
  </div>`;

const head = `<!doctype html><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;800&display=block" rel="stylesheet">
<style>*{margin:0;box-sizing:border-box}html,body{width:1200px;height:630px;overflow:hidden}
body{font-family:Geist,system-ui,sans-serif;display:flex;align-items:center;justify-content:center}</style>`;

const variants = {
  // A: dark, mark only.
  a: `${head}<body style="background:#0f172a">
    <div style="display:flex;align-items:center;gap:44px">${darkCube(250)}${stack(240, '#f8fafc', '#94a3b8')}</div>`,
  // B: dark, mark and one line, with the stages.
  b: `${head}<body style="background:radial-gradient(ellipse at 50% 40%,#1e293b 0%,#0f172a 70%)">
    <div style="display:flex;flex-direction:column;align-items:center;gap:52px">
      <div style="display:flex;align-items:center;gap:36px">${darkCube(200)}${stack(190, '#f8fafc', '#94a3b8')}</div>
      <div style="font-size:40px;font-weight:500;color:#cbd5e1;letter-spacing:-0.01em">Speedcubing practice for the CFOP method</div>
      <div style="display:flex;gap:16px">${['F2L', 'OLL', 'PLL', 'Timer', 'Smart cube']
        .map((s) => `<span style="font-size:26px;font-weight:600;color:#e2e8f0;padding:8px 22px;border-radius:999px;border:2px solid #334155;background:#1e293b">${s}</span>`).join('')}</div>
    </div>`,
  // C: light, stacked (cube over the name) so a square crop keeps it whole.
  c: `${head}<body style="background:#fafafa">
    <div style="display:flex;flex-direction:column;align-items:center;gap:34px">
      ${lightCube(220)}
      ${stack(150, '#18181b', '#71717a')}
      <div style="font-size:32px;font-weight:500;color:#52525b">F2L · OLL · PLL algorithms and timer</div>
    </div>`,
};

for (const [k, html] of Object.entries(variants)) fs.writeFileSync(path.join(dir, `ogp-${k}.html`), html);

// Comparison: each image in an X-like post card, and the 1:1 centre crop some clients use for small previews.
const card = (k, label, dark) => `
  <section style="display:grid;grid-template-columns:600px 200px;gap:28px;align-items:start">
    <div>
      <div style="font:600 22px Geist;margin-bottom:10px;color:#0f1419">${label}</div>
      <div style="background:${dark ? '#000' : '#fff'};border:1px solid ${dark ? '#2f3336' : '#cfd9de'};border-radius:16px;padding:14px 16px">
        <div style="display:flex;gap:10px;align-items:center;font:15px system-ui;color:${dark ? '#e7e9ea' : '#0f1419'}">
          <div style="width:40px;height:40px;border-radius:50%;background:#8899a6"></div><b>Someone</b><span style="color:#71767b">@someone · 1m</span></div>
        <div style="font:15px system-ui;margin:8px 0 12px 50px;color:${dark ? '#e7e9ea' : '#0f1419'}">This is great for PLL drills https://cfop.app</div>
        <div style="margin-left:50px;position:relative;border-radius:16px;overflow:hidden;border:1px solid ${dark ? '#2f3336' : '#cfd9de'}">
          <img src="ogp-${k}.png" style="display:block;width:100%;aspect-ratio:1.91/1;object-fit:cover">
          <span style="position:absolute;left:12px;bottom:12px;background:rgba(0,0,0,.77);color:#fff;font:13px system-ui;padding:0 4px;border-radius:4px">cfop.app</span>
        </div>
      </div>
    </div>
    <div>
      <div style="font:500 15px Geist;margin:4px 0 10px;color:#536471">Square centre crop</div>
      <div style="width:200px;height:200px;border-radius:12px;overflow:hidden;border:1px solid #cfd9de">
        <img src="ogp-${k}.png" style="height:200px;margin-left:${-(200 * 1200 / 630 - 200) / 2}px"></div>
    </div>
  </section>`;

fs.writeFileSync(path.join(dir, 'compare.html'), `${head.replace(/html,body\{[^}]*\}/, '').replace(/body\{[^}]*\}/, 'body{font-family:Geist,system-ui;background:#f7f9f9;padding:32px;width:920px}')}
  <div style="display:flex;flex-direction:column;gap:36px">
  ${card('a', 'A  Dark, mark only', false)}
  ${card('b', 'B  Dark, mark + one line + stages', true)}
  ${card('c', 'C  Light, stacked mark + one line', false)}
  </div>`);
