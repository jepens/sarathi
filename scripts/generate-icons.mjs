// One-off icon generator. Draws the Qissah mark (a letter Q whose tail is the
// tail of a chat bubble) geometrically, so it has no font dependency and is
// crisp at any size. Mirrors components/landing/qissah-mark.tsx (32-unit viewBox).
// Run: `node scripts/generate-icons.mjs`
import { createCanvas } from 'canvas';
import { mkdirSync, writeFileSync } from 'fs';

mkdirSync('public', { recursive: true });

const MALAM = '#0b0e22'; // tile (--q-malam)
const RING = '#f6f7fd'; // the Q
const KUNYIT = '#ffc940'; // its tail (--q-kunyit)

// scale: how much of the icon the mark's 32-unit viewBox covers.
// rounded: a tile with transparent rounded corners, for the browser tab.
// Otherwise the tile is full-bleed, because a phone cuts its own icon shape.
function icon(size, { scale, rounded = false }) {
    const c = createCanvas(size, size);
    const ctx = c.getContext('2d');

    if (rounded) {
        const r = size * 0.22;
        ctx.beginPath();
        ctx.moveTo(r, 0);
        ctx.arcTo(size, 0, size, size, r);
        ctx.arcTo(size, size, 0, size, r);
        ctx.arcTo(0, size, 0, 0, r);
        ctx.arcTo(0, 0, size, 0, r);
        ctx.closePath();
        ctx.clip();
    }
    ctx.fillStyle = MALAM;
    ctx.fillRect(0, 0, size, size);

    // viewBox units → px. The mark is centred on its own bounding box, whose
    // middle is (16.2, 16.05) because the tail reaches further than the ring.
    const k = (size * scale) / 32;
    const x = (n) => size / 2 + (n - 16.2) * k;
    const y = (n) => size / 2 + (n - 16.05) * k;

    // ring
    ctx.strokeStyle = RING;
    ctx.lineWidth = 4.8 * k;
    ctx.beginPath();
    ctx.arc(x(15), y(14.5), 9.4 * k, 0, Math.PI * 2);
    ctx.stroke();

    // tail
    ctx.fillStyle = KUNYIT;
    ctx.beginPath();
    ctx.moveTo(x(22.4), y(16.9));
    ctx.lineTo(x(29.2), y(29.4));
    ctx.lineTo(x(16.9), y(22.5));
    ctx.closePath();
    ctx.fill();

    return c.toBuffer('image/png');
}

// An .ico file holding one PNG image per size.
function ico(sizes, options) {
    const images = sizes.map((size) => ({ size, png: icon(size, options) }));
    const header = Buffer.alloc(6);
    header.writeUInt16LE(1, 2); // type: icon
    header.writeUInt16LE(images.length, 4);
    let offset = 6 + 16 * images.length;
    const entries = images.map(({ size, png }) => {
        const e = Buffer.alloc(16);
        e[0] = size; // width
        e[1] = size; // height
        e.writeUInt16LE(1, 4); // colour planes
        e.writeUInt16LE(32, 6); // bits per pixel
        e.writeUInt32LE(png.length, 8);
        e.writeUInt32LE(offset, 12);
        offset += png.length;
        return e;
    });
    return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

// Installed app (PWA) and notifications.
writeFileSync('public/icon-192x192.png', icon(192, { scale: 0.74 }));
writeFileSync('public/icon-512x512.png', icon(512, { scale: 0.74 }));
// Maskable: the mark stays inside the safe zone (the middle 80%).
writeFileSync('public/icon-512-maskable.png', icon(512, { scale: 0.6 }));
// iPhone home screen. It lives in app/, not public/: Next's app router only
// adds the <link rel="apple-touch-icon"> for app/apple-icon.png.
writeFileSync('app/apple-icon.png', icon(180, { scale: 0.74 }));
// Browser tab. Next's app router wires app/icon.png and app/favicon.ico.
writeFileSync('app/icon.png', icon(512, { scale: 0.8, rounded: true }));
writeFileSync('app/favicon.ico', ico([16, 32, 48], { scale: 0.8, rounded: true }));

console.log('Generated Qissah icons in public/, app/icon.png, app/apple-icon.png and app/favicon.ico');
