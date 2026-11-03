import { describe, expect, it } from 'vitest';
import { defaultSpoolPath, loadConfig } from '../src/config.js';

const base = {
  NETBOX_BASE_URL: 'http://10.0.0.5',
  NETBOX_USERNAME: 'bridge-ro',
  NETBOX_PASSWORD: 'pw',
  CLOUD_BASE_URL: 'https://bridge.example',
  CLOUD_SECRET: 'spire-collector-1.secret',
};

describe('defaultSpoolPath', () => {
  it('uses the Docker volume on Linux', () => {
    expect(defaultSpoolPath('linux', {})).toBe('/data/spool.sqlite');
  });
  it('uses %ProgramData%\\SpireBridge\\data on Windows', () => {
    expect(defaultSpoolPath('win32', { ProgramData: 'D:\\ProgramData' })).toBe(
      'D:\\ProgramData\\SpireBridge\\data\\spool.sqlite',
    );
    expect(defaultSpoolPath('win32', {})).toBe('C:\\ProgramData\\SpireBridge\\data\\spool.sqlite');
  });
});

describe('loadConfig', () => {
  it('accepts Windows-style paths for secrets and spool verbatim', () => {
    const cfg = loadConfig({
      ...base,
      SPOOL_PATH: 'C:\\ProgramData\\SpireBridge\\data\\spool.sqlite',
    });
    expect(cfg.spool.path).toBe('C:\\ProgramData\\SpireBridge\\data\\spool.sqlite');
  });
  it('reads COLLECTOR_ID', () => {
    expect(loadConfig({ ...base, COLLECTOR_ID: 'spire-collector-1' }).collectorId).toBe(
      'spire-collector-1',
    );
  });
});
