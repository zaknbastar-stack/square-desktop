import { useEffect, useState, type CSSProperties } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Check, Copy, ExternalLink, Link2, RefreshCw, Unplug } from 'lucide-react';
import { api } from '../../lib/api';
import { clamp, cn, errorMessage } from '../../lib/format';
import { SHORTCUTS } from '../../lib/shortcuts';
import { TRANSLATION_LANGUAGES } from '../lyrics/TranslationControls';
import { useAppStore } from '../../store/useAppStore';
import { btnDanger, btnPrimary, btnSecondary, ErrorBanner, Field, inputClass, Modal, Spinner, Switch } from '../ui';

type Tab = 'connections' | 'lyrics' | 'shortcuts';

function SettingRange({
  label,
  hint,
  value,
  min,
  max,
  step,
  suffix,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  const fill = clamp(((value - min) / (max - min)) * 100, 0, 100);
  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-white">{label}</div>
          {hint ? <div className="mt-0.5 text-xs leading-relaxed text-spotify-muted">{hint}</div> : null}
        </div>
        <span className="w-16 shrink-0 text-right text-xs tabular-nums text-spotify-muted">
          {value}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        className="sq-range mt-2"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{ '--fill': `${fill}%` } as CSSProperties}
      />
    </div>
  );
}

function SettingToggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-1">
      <div className="min-w-0">
        <div className="text-sm font-semibold text-white">{label}</div>
        {hint ? <div className="mt-0.5 text-xs leading-relaxed text-spotify-muted">{hint}</div> : null}
      </div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

export function SettingsModal() {
  const open = useAppStore((s) => s.settingsOpen);
  const setOpen = useAppStore((s) => s.setSettingsOpen);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const spotifyStatus = useAppStore((s) => s.spotifyStatus);
  const spotifyConnecting = useAppStore((s) => s.spotifyConnecting);
  const spotifyLibraryLoading = useAppStore((s) => s.spotifyLibraryLoading);
  const library = useAppStore((s) => s.library);
  const providerStatus = useAppStore((s) => s.providerStatus);
  const connectSpotify = useAppStore((s) => s.connectSpotify);
  const disconnectSpotify = useAppStore((s) => s.disconnectSpotify);
  const syncSpotifyLiked = useAppStore((s) => s.syncSpotifyLiked);
  const refreshSpotifyStatus = useAppStore((s) => s.refreshSpotifyStatus);
  const refreshSpotifyLibrary = useAppStore((s) => s.refreshSpotifyLibrary);
  const refreshProviderStatus = useAppStore((s) => s.refreshProviderStatus);
  const askConfirm = useAppStore((s) => s.askConfirm);
  const toast = useAppStore((s) => s.toast);

  const [tab, setTab] = useState<Tab>('connections');
  const [clientId, setClientId] = useState('');
  const [redirectUri, setRedirectUri] = useState('http://127.0.0.1:8888/callback');
  const [copied, setCopied] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [syncingLikes, setSyncingLikes] = useState(false);

  useEffect(() => {
    if (!open) return;
    setClientId(settings.spotifyClientId);
    setConnectError(null);
    setCopied(false);
    api.getSpotifyRedirectUri().then(setRedirectUri).catch(() => {});
    void refreshSpotifyStatus();
    // Only reset the form when the dialog opens; typing must not be overwritten.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const connected = Boolean(spotifyStatus?.connected);
  const profile = spotifyStatus?.profile ?? null;

  const copyRedirect = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast('Could not copy to the clipboard. Select the text and copy it manually.', 'warning');
    }
  };

  const openDashboard = async () => {
    try {
      await openUrl('https://developer.spotify.com/dashboard');
    } catch (error) {
      toast(`Could not open the browser: ${errorMessage(error)}`, 'error');
    }
  };

  const handleSaveClientId = () => {
    const trimmed = clientId.trim();
    if (!trimmed) {
      toast('Enter your Spotify Client ID first.', 'warning');
      return;
    }
    updateSettings({ spotifyClientId: trimmed });
    toast('Spotify Client ID saved.', 'success');
  };

  const handleConnect = async () => {
    const trimmed = clientId.trim();
    if (!trimmed) {
      setConnectError('Enter your Spotify Client ID first.');
      return;
    }
    setConnectError(null);
    updateSettings({ spotifyClientId: trimmed });
    try {
      await connectSpotify(trimmed);
    } catch (error) {
      setConnectError(errorMessage(error));
      setClientId(trimmed);
    }
  };

  const handleDisconnect = async () => {
    const ok = await askConfirm({
      title: 'Disconnect Spotify?',
      message: 'Square Desktop will delete the stored Spotify tokens from this computer. Your local library, playlists and liked songs are not changed.',
      confirmLabel: 'Disconnect',
      danger: true,
    });
    if (ok) await disconnectSpotify();
  };

  const handleSyncLikes = async () => {
    setSyncingLikes(true);
    try {
      await syncSpotifyLiked();
    } catch {
      // Store shows the error toast.
    } finally {
      setSyncingLikes(false);
    }
  };

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'connections', label: 'Connections' },
    { id: 'lyrics', label: 'Lyrics & playback' },
    { id: 'shortcuts', label: 'Keyboard shortcuts' },
  ];

  return (
    <Modal open={open} onClose={() => setOpen(false)} title="Settings" subtitle="Square Desktop 1.0.0" widthClass="max-w-3xl">
      <div className="mb-5 flex gap-1 rounded-full bg-black/30 p-1">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              'flex-1 rounded-full px-3 py-1.5 text-xs font-bold transition-colors',
              tab === item.id ? 'bg-white text-black' : 'text-spotify-muted hover:text-white'
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'connections' && (
        <div className="space-y-7">
          {/* Spotify */}
          <section>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-white">Spotify</h3>
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold',
                  connected ? 'bg-spotify-green/15 text-spotify-green' : 'bg-white/10 text-spotify-muted'
                )}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', connected ? 'bg-spotify-green' : 'bg-white/40')} />
                {connected ? `Connected as ${profile?.displayName ?? 'Spotify user'}` : 'Not connected'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-spotify-muted">
              Square Desktop uses Spotify's official Authorization Code flow with PKCE and{' '}
              <span className="font-semibold text-white/80">your own Client ID</span>. No client secret is stored, and
              tokens never leave this computer. Search returns up to 10 items per type, and in-app playback uses official
              30-second previews when Spotify provides them — full songs open in Spotify.
            </p>
            {spotifyStatus?.error ? <ErrorBanner className="mt-3" message={spotifyStatus.error} /> : null}

            <div className="mt-4 space-y-3 rounded-xl border border-white/[0.07] bg-white/[0.03] p-4">
              <Field label="Spotify Client ID" hint="Create an app in the Spotify Developer Dashboard, then paste its Client ID here.">
                <input
                  className={inputClass}
                  value={clientId}
                  onChange={(event) => setClientId(event.target.value)}
                  placeholder="Paste your Spotify app Client ID"
                  spellCheck={false}
                  autoComplete="off"
                />
              </Field>
              <Field label="Redirect URI (add this exact address in your Spotify app)" hint="The sign-in listener only runs on 127.0.0.1 port 8888 while you connect.">
                <div className="flex gap-2">
                  <code className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto rounded-lg border border-white/10 bg-black/40 px-3 py-2.5 font-mono text-xs text-white/90">
                    <Link2 size={13} className="shrink-0 text-spotify-muted" />
                    {redirectUri}
                  </code>
                  <button type="button" onClick={() => void copyRedirect()} className={cn(btnSecondary, 'shrink-0 px-3 py-2')}>
                    {copied ? <Check size={15} /> : <Copy size={15} />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </Field>

              <ol className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-spotify-muted">
                <li>
                  Open the{' '}
                  <button type="button" onClick={() => void openDashboard()} className="font-semibold text-white underline underline-offset-2 hover:text-spotify-green">
                    Spotify Developer Dashboard <ExternalLink size={11} className="inline" />
                  </button>{' '}
                  and choose <span className="font-semibold text-white/80">Create app</span>.
                </li>
                <li>
                  Add <span className="font-mono text-white/80">{redirectUri}</span> as a Redirect URI and select{' '}
                  <span className="font-semibold text-white/80">Web API</span>.
                </li>
                <li>Copy the app's Client ID into the field above, then click Connect Spotify.</li>
                <li>
                  While the app is in Development mode, the app owner needs Spotify Premium and your Spotify account must be
                  added under <span className="font-semibold text-white/80">User Management</span> (up to 5 users). In
                  Development mode, playlist items load only for playlists you own or collaborate on.
                </li>
                <li>Finish signing in in your browser. This window updates as soon as Spotify redirects back.</li>
              </ol>

              {connectError ? <ErrorBanner message={connectError} /> : null}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {connected ? (
                  <>
                    <button type="button" className={btnPrimary} onClick={() => void handleSyncLikes()} disabled={syncingLikes}>
                      {syncingLikes ? <Spinner size={15} /> : null}
                      {syncingLikes ? 'Importing…' : 'Import liked songs'}
                    </button>
                    <button
                      type="button"
                      className={btnSecondary}
                      disabled={spotifyLibraryLoading}
                      onClick={() => {
                        void refreshSpotifyLibrary();
                        void refreshSpotifyStatus();
                        void refreshProviderStatus();
                      }}
                    >
                      {spotifyLibraryLoading ? <Spinner size={15} /> : <RefreshCw size={15} />}
                      Refresh Spotify library
                    </button>
                    <button type="button" className={cn(btnDanger, 'ml-auto py-2')} onClick={() => void handleDisconnect()}>
                      <Unplug size={15} /> Disconnect
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className={btnPrimary}
                      onClick={() => void handleConnect()}
                      disabled={spotifyConnecting || !clientId.trim()}
                    >
                      {spotifyConnecting ? <Spinner size={15} /> : null}
                      {spotifyConnecting ? 'Finish in your browser…' : 'Connect Spotify'}
                    </button>
                    <button type="button" className={btnSecondary} onClick={handleSaveClientId} disabled={!clientId.trim()}>
                      Save Client ID
                    </button>
                  </>
                )}
              </div>
              {connected && profile ? (
                <p className="text-[11px] leading-relaxed text-spotify-subdued">
                  Importing liked songs adds your 50 most recent Spotify liked tracks to Square Desktop's Liked Songs. Toggling
                  the heart on a Spotify track also updates your Spotify library while connected.
                </p>
              ) : null}
            </div>
          </section>

          {/* YouTube Music */}
          <section>
            <h3 className="mb-2 text-base font-bold text-white">YouTube Music</h3>
            <div className="space-y-2 rounded-xl border border-white/[0.07] bg-white/[0.03] p-4 text-xs leading-relaxed text-spotify-muted">
              <p>
                No account or API key is needed. Search, albums, artists and playlists use YouTube Music's public web
                endpoints. Playback uses the official embedded{' '}
                <span className="font-semibold text-white/80">youtube-nocookie.com</span> player — Square Desktop never
                extracts streams or proxies media.
              </p>
              <p>
                Some videos block embedding or require sign-in. When that happens, press Play to retry or use{' '}
                <span className="font-semibold text-white/80">Open in YouTube Music</span> in the player to watch it there.
              </p>
            </div>
          </section>

          {/* Local library */}
          <section>
            <h3 className="mb-2 text-base font-bold text-white">Local library</h3>
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-4 text-xs leading-relaxed text-spotify-muted">
              <p>
                {providerStatus?.localTracks ?? 0} local {(providerStatus?.localTracks ?? 0) === 1 ? 'track' : 'tracks'} in{' '}
                {library?.folders.length ?? 0} {(library?.folders.length ?? 0) === 1 ? 'folder' : 'folders'}. Supported formats:
                MP3, FLAC, M4A/MP4, AAC, OGG, Opus, WAV and WebM. Tags and embedded lyrics are read into the local database,
                and a matching <span className="font-mono text-white/80">.lrc</span> file next to an audio file is detected
                automatically.
              </p>
              <p className="mt-2 text-spotify-subdued">
                Database, artwork cache, settings and tokens are stored in your Windows app data folder for Square Desktop.
                Nothing is uploaded and there is no telemetry.
              </p>
            </div>
          </section>
        </div>
      )}

      {tab === 'lyrics' && (
        <div className="space-y-6">
          <section className="space-y-4">
            <h3 className="text-base font-bold text-white">Lyrics appearance</h3>
            <SettingRange label="Text size" value={Math.round(settings.lyricsFontSize)} min={14} max={48} step={1} suffix=" px" onChange={(value) => updateSettings({ lyricsFontSize: value })} />
            <SettingRange
              label="Line spacing"
              value={Number(settings.lyricsLineSpacing.toFixed(2))}
              min={1.1}
              max={2.2}
              step={0.05}
              onChange={(value) => updateSettings({ lyricsLineSpacing: value })}
            />
            <SettingRange
              label="Translation size"
              value={Math.round(settings.lyricsTranslationSize)}
              min={12}
              max={26}
              step={1}
              suffix=" px"
              onChange={(value) => updateSettings({ lyricsTranslationSize: value })}
            />
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="mb-1.5 text-sm font-semibold text-white">Alignment</div>
                <div className="flex rounded-lg bg-black/30 p-0.5">
                  {(['left', 'center'] as const).map((align) => (
                    <button
                      key={align}
                      type="button"
                      onClick={() => updateSettings({ lyricsAlign: align })}
                      className={cn(
                        'flex-1 rounded-md py-1.5 text-xs font-semibold capitalize transition',
                        settings.lyricsAlign === align ? 'bg-white/15 text-white' : 'text-spotify-muted hover:text-white'
                      )}
                    >
                      {align}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1.5 text-sm font-semibold text-white">Typeface</div>
                <div className="flex rounded-lg bg-black/30 p-0.5">
                  {(['sans', 'serif'] as const).map((family) => (
                    <button
                      key={family}
                      type="button"
                      onClick={() => updateSettings({ lyricsFontFamily: family })}
                      className={cn(
                        'flex-1 rounded-md py-1.5 text-xs font-semibold capitalize transition',
                        family === 'serif' && 'font-serif',
                        settings.lyricsFontFamily === family ? 'bg-white/15 text-white' : 'text-spotify-muted hover:text-white'
                      )}
                    >
                      {family}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="space-y-2 border-t border-white/[0.07] pt-5">
            <h3 className="mb-1 text-base font-bold text-white">Translation</h3>
            <Field label="Translate into" hint="Used by the Translate button and automatic translation.">
              <select
                className={inputClass}
                value={settings.translationLanguage}
                onChange={(event) => updateSettings({ translationLanguage: event.target.value })}
              >
                {TRANSLATION_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code} className="bg-[#1f1f1f] text-white">
                    {lang.label}
                  </option>
                ))}
              </select>
            </Field>
            <SettingToggle
              label="Translate automatically"
              hint="Translate lyrics with MyMemory when a song loads. MyMemory has a free daily character limit."
              checked={settings.autoTranslate}
              onChange={(next) => updateSettings({ autoTranslate: next, showTranslation: next ? true : settings.showTranslation })}
            />
            <SettingToggle
              label="Show translation under lyrics"
              hint="Display translated lines beneath each original line."
              checked={settings.showTranslation}
              onChange={(next) => updateSettings({ showTranslation: next })}
            />
          </section>

          <section className="space-y-2 border-t border-white/[0.07] pt-5">
            <h3 className="mb-1 text-base font-bold text-white">Behaviour</h3>
            <SettingToggle
              label="Auto-scroll lyrics"
              hint="Follow the active line during playback. Scrolling manually pauses following for 5 seconds."
              checked={settings.lyricsAutoScroll}
              onChange={(next) => updateSettings({ lyricsAutoScroll: next })}
            />
            <SettingToggle
              label="Word-by-word highlight"
              hint="Use word timings from TTML lyrics when available."
              checked={settings.wordHighlight}
              onChange={(next) => updateSettings({ wordHighlight: next })}
            />
            <SettingToggle
              label="Fetch lyrics automatically"
              hint="Look up lyrics when a song starts. You can always search or import lyrics manually."
              checked={settings.lyricsAutoFetch}
              onChange={(next) => updateSettings({ lyricsAutoFetch: next })}
            />
            <SettingToggle
              label="Keep the lyrics panel open"
              hint="Show the persistent lyrics side panel next to the main content."
              checked={settings.rightPanelOpen}
              onChange={(next) => updateSettings({ rightPanelOpen: next })}
            />
          </section>

          <section className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-4 text-xs leading-relaxed text-spotify-muted">
            <p>
              Lyrics order: your edits and imports first, then a local <span className="font-mono text-white/80">.lrc</span>{' '}
              file, embedded tags, and finally AMLL TTML DB, lrc.red, LRCLIB and Lyrics.ovh. Word-level sync comes from TTML
              sources. Translation uses MyMemory (free, daily limit) and is cached per song and language.
            </p>
          </section>
        </div>
      )}

      {tab === 'shortcuts' && (
        <div>
          <p className="mb-4 text-xs leading-relaxed text-spotify-muted">
            Shortcuts work when you are not typing in a text field. Windows media keys also control Square Desktop while
            it is running.
          </p>
          <div className="overflow-hidden rounded-xl border border-white/[0.07]">
            <table className="w-full text-left text-sm">
              <thead className="bg-white/[0.04] text-[11px] uppercase tracking-wider text-spotify-muted">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Shortcut</th>
                  <th className="px-4 py-2.5 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {SHORTCUTS.map((shortcut, index) => (
                  <tr key={`${shortcut.action}-${index}`} className="border-t border-white/[0.05]">
                    <td className="whitespace-nowrap px-4 py-2.5 align-top">
                      <span className="inline-flex flex-wrap items-center gap-1">
                        {shortcut.keys.map((key) => (
                          <kbd key={key} className="rounded-md border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-white/90">
                            {key}
                          </kbd>
                        ))}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 align-top text-xs leading-relaxed text-spotify-muted">
                      <span className="mr-2 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white/55">
                        {shortcut.group}
                      </span>
                      {shortcut.action}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}
