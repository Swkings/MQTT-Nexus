import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_SETTINGS, validateSettings } from '../../shared/messageLog.js';
import { openNodeFiles } from './nodeLogFiles.js';
import { createStorage } from '../../shared/storage.js';

export async function openDesktopStorage(userData: string, flush: () => void) {
  const directory = join(userData, 'messages');
  const files = await openNodeFiles(directory);
  const configFile = join(directory, 'settings.json');
  let settings = DEFAULT_SETTINGS;
  try {
    settings = validateSettings(JSON.parse(await readFile(configFile, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error('Cannot load message storage settings from ' + configFile + ' (' + String(error) + ')');
    }
  }
  return createStorage(files, directory, settings, async value => {
    const temp = configFile + '.' + crypto.randomUUID() + '.tmp';
    await writeFile(temp, JSON.stringify(value) + '\n', { flag: 'wx', mode: 0o600 });
    await rename(temp, configFile);
  }, flush);
}
