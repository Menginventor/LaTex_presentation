/**
 * Client-side Google Drive integration (GIS OAuth2 + Drive REST API v3).
 * Works on both localhost and static hosting (GitHub Pages) with zero backend.
 */

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const CLIENT_ID_STORAGE_KEY = 'latex_pres_gdrive_client_id';
const LAST_FILE_STORAGE_KEY = 'latex_pres_gdrive_last_file';

export interface DriveFileItem {
  id: string;
  name: string;
  modifiedTime?: string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: { access_token?: string; error?: string; error_description?: string }) => void;
          }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
        };
      };
    };
  }
}

export function getSavedGoogleClientId(): string {
  const envId = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_GOOGLE_CLIENT_ID;
  if (envId && envId.trim()) return envId.trim();
  try {
    return localStorage.getItem(CLIENT_ID_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveGoogleClientId(clientId: string): void {
  try {
    if (clientId.trim()) {
      localStorage.setItem(CLIENT_ID_STORAGE_KEY, clientId.trim());
    } else {
      localStorage.removeItem(CLIENT_ID_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getLastDriveFile(): DriveFileItem | null {
  try {
    const raw = localStorage.getItem(LAST_FILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.id === 'string' && typeof parsed.name === 'string') {
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

export function setLastDriveFile(file: DriveFileItem | null): void {
  try {
    if (file) {
      localStorage.setItem(LAST_FILE_STORAGE_KEY, JSON.stringify(file));
    } else {
      localStorage.removeItem(LAST_FILE_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

let gisLoadPromise: Promise<void> | null = null;

function loadGisScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity Services script. Check your internet connection.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function requestDriveAccessToken(
  clientId: string,
  prompt: '' | 'consent' = ''
): Promise<string> {
  if (!clientId.trim()) {
    throw new Error('Please enter a Google OAuth 2.0 Web Client ID first.');
  }
  await loadGisScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity Services did not initialize.');
  }

  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.error) {
          reject(new Error(resp.error_description || resp.error));
        } else if (resp.access_token) {
          resolve(resp.access_token);
        } else {
          reject(new Error('No access token returned from Google.'));
        }
      },
    });
    client.requestAccessToken({ prompt });
  });
}

export async function listDriveTexFiles(accessToken: string): Promise<DriveFileItem[]> {
  const q = encodeURIComponent("name contains '.tex' and trashed = false");
  const fields = encodeURIComponent('files(id,name,modifiedTime)');
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&orderBy=modifiedTime%20desc&pageSize=30`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Drive list failed (${res.status}): ${text.slice(0, 140)}`);
  }
  const data = await res.json();
  return Array.isArray(data.files) ? data.files : [];
}

export async function loadDriveTexFile(accessToken: string, fileId: string): Promise<string> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Drive load failed (${res.status}): ${text.slice(0, 140)}`);
  }
  return res.text();
}

export async function saveDriveTexFile(
  accessToken: string,
  opts: { fileId?: string; fileName: string; content: string }
): Promise<DriveFileItem> {
  const safeName = opts.fileName.trim().endsWith('.tex')
    ? opts.fileName.trim()
    : `${opts.fileName.trim() || 'presentation'}.tex`;

  const metadata = opts.fileId
    ? { name: safeName }
    : { name: safeName, mimeType: 'text/plain' };

  const boundary = 'texpres_drive_boundary_' + Date.now();
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: text/plain; charset=UTF-8\r\n\r\n` +
    `${opts.content}\r\n` +
    `--${boundary}--`;

  const url = opts.fileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(opts.fileId)}?uploadType=multipart&fields=id,name,modifiedTime`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime';

  const res = await fetch(url, {
    method: opts.fileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Drive save failed (${res.status}): ${text.slice(0, 140)}`);
  }

  return res.json();
}
