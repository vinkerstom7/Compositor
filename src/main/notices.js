const { Notification, nativeImage } = require('electron');

const KEEP = 30;
const RED = [61, 77, 255, 255];
const alive = [];
let icon = null;

function show({ id, title, body, sound }, iconPath, onOpen) {
  if (!Notification.isSupported()) return false;
  icon ??= nativeImage.createFromPath(iconPath);
  const toast = new Notification({ id: String(id), groupId: 'demandas', title: String(title || ''), body: String(body || ''), silent: !sound, icon });
  toast.on('click', () => onOpen(String(id)));
  alive.push(toast);
  if (alive.length > KEEP) alive.shift();
  toast.show();
  return true;
}

function dotted(image) {
  const { width, height } = image.getSize();
  const px = image.toBitmap();
  const r = width * 0.21;
  const [cx, cy] = [width - r - 0.5, height - r - 0.5];
  const cover = (n) => Math.min(1, Math.max(0, n + 0.5));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const far = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const hole = cover(r + width * 0.07 - far);
      if (!hole) continue;
      const dot = cover(r - far);
      const at = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) px[at + c] = Math.round(px[at + c] * (1 - hole) + RED[c] * dot);
    }
  return nativeImage.createFromBitmap(px, { width, height });
}

let faces = null;
let last = null;

function mark(next) {
  last = next;
  const { win, tray, trayPath, count, picture } = next;
  const label = count ? `Gambiarra, ${count} ${count === 1 ? 'novidade' : 'novidades'}` : 'Gambiarra';
  if (tray) {
    if (!faces) {
      const plain = nativeImage.createFromPath(trayPath);
      faces = { plain, dotted: dotted(plain) };
    }
    tray.setImage(count ? faces.dotted : faces.plain);
    tray.setToolTip(label);
  }
  if (win && process.platform === 'win32') win.setOverlayIcon(count && picture ? nativeImage.createFromDataURL(picture) : null, count ? label : '');
}

const markAgain = () => { if (last) mark(last); };

module.exports = { show, mark, markAgain, dotted };
