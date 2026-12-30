import React, { useEffect, useState } from 'react';
import { Cloud, Download, FolderOpen, LogOut, RefreshCw, Save, Settings, X } from 'lucide-react';
import {
  getLastDriveFile,
  getSavedGoogleClientId,
  listDriveTexFiles,
  loadDriveTexFile,
  requestDriveAccessToken,
  saveDriveTexFile,
  saveGoogleClientId,
  setLastDriveFile,
  type DriveFileItem,
} from '../services/googleDrive';

interface GoogleDriveModalProps {
  deckTitle: string;
  texSource: string;
  onLoadTex: (tex: string, fileName: string) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

export const GoogleDriveModal: React.FC<GoogleDriveModalProps> = ({
  deckTitle,
  texSource,
  onLoadTex,
  onNotify,
  onClose,
}) => {
  const defaultFileName = `${
    deckTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'presentation'
  }.tex`;

  const [clientId, setClientId] = useState<string>(() => getSavedGoogleClientId());
  const [showSetup, setShowSetup] = useState<boolean>(() => !getSavedGoogleClientId());
  const [accessToken, setAccessToken] = useState<string>('');
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [currentFile, setCurrentFile] = useState<DriveFileItem | null>(() => getLastDriveFile());
  const [fileName, setFileName] = useState<string>(
    () => getLastDriveFile()?.name || defaultFileName
  );
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [copiedOrigin, setCopiedOrigin] = useState(false);

  const refreshFiles = async (token: string) => {
    setBusy(true);
    setError('');
    try {
      const list = await listDriveTexFiles(token);
      setFiles(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleConnect = async (prompt: '' | 'consent' = '') => {
    setBusy(true);
    setError('');
    try {
      saveGoogleClientId(clientId);
      const token = await requestDriveAccessToken(clientId, prompt);
      setAccessToken(token);
      setShowSetup(false);
      await refreshFiles(token);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNew = async () => {
    if (!accessToken) return;
    setBusy(true);
    setError('');
    try {
      const saved = await saveDriveTexFile(accessToken, {
        fileName,
        content: texSource,
      });
      setCurrentFile(saved);
      setLastDriveFile(saved);
      setFileName(saved.name);
      await refreshFiles(accessToken);
      onNotify(`Saved "${saved.name}" to Google Drive`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleOverwrite = async () => {
    if (!accessToken || !currentFile) return;
    setBusy(true);
    setError('');
    try {
      const saved = await saveDriveTexFile(accessToken, {
        fileId: currentFile.id,
        fileName,
        content: texSource,
      });
      setCurrentFile(saved);
      setLastDriveFile(saved);
      setFileName(saved.name);
      await refreshFiles(accessToken);
      onNotify(`Updated "${saved.name}" on Google Drive`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleLoadFile = async (file: DriveFileItem) => {
    if (!accessToken) return;
    setBusy(true);
    setError('');
    try {
      const content = await loadDriveTexFile(accessToken, file.id);
      setCurrentFile(file);
      setLastDriveFile(file);
      setFileName(file.name);
      onLoadTex(content, file.name);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const origin = window.location.origin;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card gdrive-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 620 }}
      >
        <div className="modal-header">
          <div className="modal-title">
            <Cloud size={18} />
            <span>Google Drive — Save &amp; Load .tex</span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {accessToken && (
              <button
                className="btn-tiny"
                onClick={() => setShowSetup((s) => !s)}
                title="OAuth Client ID Settings"
              >
                <Settings size={14} />
              </button>
            )}
            <button className="btn-tiny" onClick={onClose} title="Close (Esc)">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {error && <div className="gdrive-error">{error}</div>}

          {(!accessToken || showSetup) && (
            <div className="gdrive-setup-box">
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
                Connect Google Drive (Client-Side OAuth 2.0)
              </div>
              <p className="hint-text" style={{ marginTop: 0, marginBottom: 10 }}>
                Uses <code>drive.file</code> scope (only accesses <code>.tex</code> files created or opened by this app). Add this origin to your Google Cloud OAuth Web Client:
              </p>
              <div className="gdrive-origin-row">
                <code>{origin}</code>
                <button
                  className="btn-chip"
                  onClick={() => {
                    navigator.clipboard?.writeText(origin).catch(() => {});
                    setCopiedOrigin(true);
                    setTimeout(() => setCopiedOrigin(false), 1800);
                  }}
                >
                  {copiedOrigin ? 'Copied!' : 'Copy Origin'}
                </button>
              </div>
              <label className="field-label" style={{ marginTop: 10 }}>
                Google OAuth 2.0 Web Client ID
                <input
                  type="text"
                  placeholder="1234567890-xxxx.apps.googleusercontent.com"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                />
              </label>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <button
                  className="btn-primary"
                  disabled={busy || !clientId.trim()}
                  onClick={() => handleConnect('consent')}
                >
                  <Cloud size={14} /> {busy ? 'Connecting…' : 'Sign in with Google Drive'}
                </button>
                {accessToken && (
                  <button
                    className="btn-secondary"
                    onClick={() => {
                      setAccessToken('');
                      setFiles([]);
                      setShowSetup(true);
                    }}
                  >
                    <LogOut size={14} /> Sign Out
                  </button>
                )}
              </div>
            </div>
          )}

          {accessToken && !showSetup && (
            <>
              {/* Save section */}
              <div className="gdrive-section">
                <div className="gdrive-section-title">Save Current Deck to Drive</div>
                <div className="gdrive-save-row">
                  <input
                    type="text"
                    value={fileName}
                    onChange={(e) => setFileName(e.target.value)}
                    placeholder="presentation.tex"
                  />
                  {currentFile && (
                    <button
                      className="btn-primary"
                      disabled={busy}
                      onClick={handleOverwrite}
                      title={`Overwrite ${currentFile.name}`}
                    >
                      <Save size={14} /> Update
                    </button>
                  )}
                  <button
                    className="btn-secondary"
                    disabled={busy}
                    onClick={handleSaveNew}
                    title="Create a new .tex file in Google Drive"
                  >
                    <Download size={14} /> Save New
                  </button>
                </div>
                {currentFile && (
                  <div className="hint-text" style={{ marginTop: 5 }}>
                    Linked file: <strong>{currentFile.name}</strong>
                  </div>
                )}
              </div>

              {/* Load section */}
              <div className="gdrive-section">
                <div className="gdrive-section-header">
                  <span className="gdrive-section-title">Load .tex File from Drive</span>
                  <button
                    className="btn-tiny"
                    disabled={busy}
                    onClick={() => refreshFiles(accessToken)}
                    title="Refresh file list"
                  >
                    <RefreshCw size={13} />
                  </button>
                </div>

                {files.length === 0 ? (
                  <div className="hint-text">
                    {busy
                      ? 'Loading files…'
                      : 'No .tex files found yet. Click "Save New" above to create your first presentation on Drive.'}
                  </div>
                ) : (
                  <div className="gdrive-file-list">
                    {files.map((f) => (
                      <div key={f.id} className="gdrive-file-row">
                        <div className="gdrive-file-info">
                          <span className="gdrive-file-name">{f.name}</span>
                          {f.modifiedTime && (
                            <span className="gdrive-file-date">
                              {new Date(f.modifiedTime).toLocaleString()}
                            </span>
                          )}
                        </div>
                        <button
                          className="btn-secondary"
                          disabled={busy}
                          onClick={() => handleLoadFile(f)}
                        >
                          <FolderOpen size={13} /> Load
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
