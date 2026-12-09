// One-off generator for docs/brand: the Qissah logo as vector (SVG) and PNG
// files, for use outside the app (profile photos, documents, print).
//
// Run: node scripts/generate-brand-kit.mjs <path to the Bricolage Grotesque variable .ttf>
//
// The typeface is Bricolage Grotesque (SIL Open Font License 1.1), from
// https://fonts.google.com/specimen/Bricolage+Grotesque. It is read here only to
// turn the letters "issah" into outlines, so the logo files need no font; the
// font file itself is not kept in the repo. fontkit is not a direct dependency:
// it is installed with @react-pdf/renderer.
//
// The drawing mirrors components/landing/qissah-mark.tsx (QissahMark and
// QissahWordmark) and scripts/generate-icons.mjs. Change those together.
import * as fontkit from 'fontkit';
import { createCanvas } from 'canvas';
import { mkdirSync, writeFileSync } from 'fs';

const fontPath = process.argv[2];
if (!fontPath) {
    console.error('Usage: node scripts/generate-brand-kit.mjs <BricolageGrotesque variable .ttf>');
    process.exit(1);
}

const OUT = 'docs/brand';
const MALAM = '#0b0e22'; // --q-malam
const TERANG = '#f6f7fd'; // the landing page's foreground
const KUNYIT = '#ffc940'; // --q-kunyit

// Everything is drawn in "mark units" (the mark's 32-unit viewBox) times U, so
// path numbers keep enough decimals.
const U = 10;
const EM = 32 * U; // QissahWordmark sizes the mark at 1em

// ── The mark ────────────────────────────────────────────────────────────
const RING = { cx: 15 * U, cy: 14.5 * U, r: 9.4 * U, width: 4.8 * U };
const TAIL = [
    [22.4 * U, 16.9 * U],
    [29.2 * U, 29.4 * U],
    [16.9 * U, 22.5 * U],
];
// Ink bounds of the mark: the ring's outer edge, and the tail's tip.
const MARK_BOX = { x0: 3.2 * U, y0: 2.7 * U, x1: 29.2 * U, y1: 29.4 * U };

/** The ring as a filled shape (outer circle minus inner), so no renderer has to stroke. */
function ringPath(dx = 0, dy = 0) {
    const circle = (r) => {
        const x = RING.cx + dx;
        const y = RING.cy + dy;
        return `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`;
    };
    return circle(RING.r + RING.width / 2) + circle(RING.r - RING.width / 2);
}
function tailPath(dx = 0, dy = 0) {
    return 'M' + TAIL.map(([x, y]) => `${n(x + dx)} ${n(y + dy)}`).join('L') + 'Z';
}
function n(value) {
    return String(Math.round(value * 100) / 100);
}

// ── The letters ─────────────────────────────────────────────────────────
// As the site header draws them: bold, width 88% (.q-display), optical size of
// the header's 1.6rem, letter-spacing -0.02em.
const font = fontkit.openSync(fontPath).getVariation({ wght: 700, wdth: 88, opsz: 25.6 });
const glyphScale = EM / font.unitsPerEm;
const LETTER_SPACING = -0.02 * EM;
// QissahWordmark: the mark box is 1em, shifted down 0.19em from the baseline it
// sits on, and the letters start 0.1em inside its right edge.
const BASELINE = 0.81 * EM;
const TEXT_X = 0.9 * EM;

const run = font.layout('issah');
let pen = TEXT_X;
const letters = run.glyphs.map((glyph, i) => {
    const path = glyph.path.scale(glyphScale, -glyphScale).translate(pen, BASELINE);
    pen += run.positions[i].xAdvance * glyphScale + LETTER_SPACING;
    return path;
});
const lettersBox = letters.reduce(
    (box, path) => ({
        x0: Math.min(box.x0, path.bbox.minX),
        y0: Math.min(box.y0, path.bbox.minY),
        x1: Math.max(box.x1, path.bbox.maxX),
        y1: Math.max(box.y1, path.bbox.maxY),
    }),
    { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity },
);

// ── Compositions ────────────────────────────────────────────────────────
// Each has a viewBox and a draw list; the same list becomes SVG and PNG.
const PAD = 0.12 * EM; // clear space around the logo files

function logo(ink) {
    const x0 = Math.min(MARK_BOX.x0, lettersBox.x0) - PAD;
    const y0 = Math.min(MARK_BOX.y0, lettersBox.y0) - PAD;
    const x1 = Math.max(MARK_BOX.x1, lettersBox.x1) + PAD;
    const y1 = Math.max(MARK_BOX.y1, lettersBox.y1) + PAD;
    return {
        box: [x0, y0, x1 - x0, y1 - y0],
        shapes: [
            { d: ringPath(), fill: ink, rule: 'evenodd' },
            { d: tailPath(), fill: KUNYIT },
            { d: letters.map((p) => p.toSVG()).join(''), fill: ink, paths: letters },
        ],
    };
}

/** The mark alone, centred on its ink in a square. `cover` is how much of the square it spans. */
function mark(ink, { cover, tile = null, radius = 0 }) {
    const side = 32 * U;
    const k = cover; // the mark's 32-unit box scaled to `cover` of the square
    const cx = (MARK_BOX.x0 + MARK_BOX.x1) / 2;
    const cy = (MARK_BOX.y0 + MARK_BOX.y1) / 2;
    // Draw in a square whose centre is the ink centre, zoomed so the 32-unit box covers `cover`.
    const view = side / k;
    const x0 = cx - view / 2;
    const y0 = cy - view / 2;
    const shapes = [];
    if (tile) shapes.push({ rect: [x0, y0, view, view, radius * view], fill: tile });
    shapes.push({ d: ringPath(), fill: ink, rule: 'evenodd' }, { d: tailPath(), fill: KUNYIT });
    return { box: [x0, y0, view, view], shapes };
}

function svg({ box, shapes }) {
    const body = shapes
        .map((s) => {
            if (s.rect) {
                const [x, y, w, h, r] = s.rect;
                return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${r ? ` rx="${n(r)}"` : ''} fill="${s.fill}"/>`;
            }
            return `<path d="${s.d}" fill="${s.fill}"${s.rule ? ` fill-rule="${s.rule}"` : ''}/>`;
        })
        .join('\n  ');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map(n).join(' ')}" role="img" aria-label="Qissah">\n  <title>Qissah</title>\n  ${body}\n</svg>\n`;
}

function png({ box, shapes }, width) {
    const [bx, by, bw, bh] = box;
    const k = width / bw;
    const canvas = createCanvas(width, Math.round(bh * k));
    const ctx = canvas.getContext('2d');
    ctx.scale(k, k);
    ctx.translate(-bx, -by);
    for (const s of shapes) {
        ctx.fillStyle = s.fill;
        ctx.beginPath();
        if (s.rect) {
            const [x, y, w, h, r] = s.rect;
            if (r) ctx.roundRect(x, y, w, h, r);
            else ctx.rect(x, y, w, h);
            ctx.fill();
        } else if (s.paths) {
            for (const p of s.paths) p.toFunction()(ctx);
            ctx.fill();
        } else if (s.rule) {
            ctx.arc(RING.cx, RING.cy, RING.r + RING.width / 2, 0, Math.PI * 2);
            ctx.arc(RING.cx, RING.cy, RING.r - RING.width / 2, 0, Math.PI * 2, true);
            ctx.fill('evenodd');
        } else {
            TAIL.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            ctx.closePath();
            ctx.fill();
        }
    }
    return canvas.toBuffer('image/png');
}

mkdirSync(OUT, { recursive: true });
const write = (name, data) => writeFileSync(`${OUT}/${name}`, data);

// The logo (mark + letters), for dark and for light backgrounds.
for (const [name, ink] of [
    ['qissah-logo-on-dark', TERANG],
    ['qissah-logo-on-light', MALAM],
]) {
    write(`${name}.svg`, svg(logo(ink)));
    write(`${name}.png`, png(logo(ink), 2400));
}
// The mark alone, transparent.
for (const [name, ink] of [
    ['qissah-mark-on-dark', TERANG],
    ['qissah-mark-on-light', MALAM],
]) {
    write(`${name}.svg`, svg(mark(ink, { cover: 0.92 })));
    write(`${name}.png`, png(mark(ink, { cover: 0.92 }), 1024));
}
// The app icon: the mark on a rounded night-blue tile.
write('qissah-icon.svg', svg(mark(TERANG, { cover: 0.74, tile: MALAM, radius: 0.22 })));
write('qissah-icon.png', png(mark(TERANG, { cover: 0.74, tile: MALAM, radius: 0.22 }), 1024));
// Profile photo (WhatsApp Business, social media): a full square, because the
// platform cuts its own circle. The mark stays well inside that circle.
write('qissah-profile.png', png(mark(TERANG, { cover: 0.56, tile: MALAM }), 1024));

console.log(`Generated the Qissah brand kit in ${OUT}/`);
