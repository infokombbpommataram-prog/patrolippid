import { describe, expect, it } from 'vitest';
import { buildListFilesUrl } from './driveClient';

describe('buildListFilesUrl', () => {
  it('meminta field dengan awalan files(...) sesuai Drive v3', () => {
    const url = buildListFilesUrl('FOLDER123');
    const decoded = decodeURIComponent(url);
    expect(decoded).toContain('fields=files(');
    expect(decoded).not.toMatch(/fields=id,/);
    expect(decoded).toContain('files(id,name,mimeType');
  });

  it('menyertakan nextPageToken di luar files(...)', () => {
    const decoded = decodeURIComponent(buildListFilesUrl('F', 'TOKEN'));
    expect(decoded).toContain('),nextPageToken');
    expect(decoded).toContain('pageToken=TOKEN');
  });

  it('memfilter folder dan trashed', () => {
    const decoded = decodeURIComponent(buildListFilesUrl('FOLDER123'));
    expect(decoded).toContain("'FOLDER123' in parents and trashed = false");
    expect(decoded).toContain("mimeType != 'application/vnd.google-apps.folder'");
  });
});
