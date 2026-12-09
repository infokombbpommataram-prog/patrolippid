import { getGoogleAccessToken, ServiceAccountCredentials } from './googleAuth';

const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.readonly'];

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  md5Checksum?: string;
  webViewLink?: string;
}

const FIELDS = 'id,name,mimeType,modifiedTime,size,md5Checksum,webViewLink,nextPageToken';

export class DriveClient {
  constructor(private readonly creds: ServiceAccountCredentials) {}

  async listFolderFiles(folderId: string, maxFiles = 500): Promise<DriveFileMeta[]> {
    if (!folderId) return [];
    const token = await getGoogleAccessToken(this.creds, DRIVE_SCOPES);
    const q = encodeURIComponent(`'${folderId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`);
    const files: DriveFileMeta[] = [];
    let pageToken: string | undefined;

    do {
      const url =
        `https://www.googleapis.com/drive/v3/files?q=${q}` +
        `&fields=${encodeURIComponent(FIELDS)}&pageSize=100&orderBy=modifiedTime desc` +
        (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
      const resp = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!resp.ok) {
        throw new Error(`Drive files.list error (${resp.status}): ${await resp.text()}`);
      }
      const json = (await resp.json()) as { files?: DriveFileMeta[]; nextPageToken?: string };
      files.push(...(json.files || []));
      pageToken = json.nextPageToken;
    } while (pageToken && files.length < maxFiles);

    return files.slice(0, maxFiles);
  }

  async checkPublicAccess(fileId: string): Promise<boolean> {
    try {
      const resp = await fetch(`https://drive.google.com/file/d/${fileId}/view`, {
        method: 'GET',
        redirect: 'manual',
        headers: { Range: 'bytes=0-0' }
      });
      // File publik mengalihkan ke halaman penampil atau mengembalikan 200.
      return resp.status >= 200 && resp.status < 400;
    } catch {
      return false;
    }
  }

  async downloadFile(
    fileId: string,
    maxBytes = 15 * 1024 * 1024
  ): Promise<{ bytes: Uint8Array; mimeType: string; size: number }> {
    const token = await getGoogleAccessToken(this.creds, DRIVE_SCOPES);
    const metaResp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,mimeType,size`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!metaResp.ok) {
      throw new Error(`Drive get file error (${metaResp.status}): ${await metaResp.text()}`);
    }
    const meta = (await metaResp.json()) as { mimeType: string; size?: string };
    if (meta.size && Number(meta.size) > maxBytes) {
      throw new Error(`File terlalu besar (${meta.size} byte, maks ${maxBytes})`);
    }

    const resp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!resp.ok) {
      throw new Error(`Drive download error (${resp.status}): ${await resp.text()}`);
    }
    const buf = await resp.arrayBuffer();
    if (buf.byteLength > maxBytes) {
      throw new Error(`File terlalu besar (${buf.byteLength} byte, maks ${maxBytes})`);
    }
    return { bytes: new Uint8Array(buf), mimeType: meta.mimeType, size: buf.byteLength };
  }
}
