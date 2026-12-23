const { app, safeStorage } = require('electron');
const fs = require('fs/promises');
const path = require('path');

const file = () => path.join(app.getPath('userData'), 'cofre.json');
const memory = new Map();

async function readAll() {
  try {
    const data = JSON.parse(await fs.readFile(file(), 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

async function get(name) {
  if (memory.has(name)) return memory.get(name);
  if (!safeStorage.isEncryptionAvailable()) return '';
  const saved = (await readAll())[name];
  if (!saved) return '';
  try {
    const value = safeStorage.decryptString(Buffer.from(saved, 'base64'));
    memory.set(name, value);
    return value;
  } catch {
    return '';
  }
}

async function set(name, value) {
  memory.set(name, value);
  if (!safeStorage.isEncryptionAvailable()) return false;
  const all = await readAll();
  if (value) all[name] = safeStorage.encryptString(value).toString('base64');
  else delete all[name];
  const temp = `${file()}.novo`;
  await fs.writeFile(temp, JSON.stringify(all));
  await fs.rename(temp, file());
  return true;
}

module.exports = { get, set };
