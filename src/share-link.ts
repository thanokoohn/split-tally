/**
 * Share link controls for QR displays.
 * "Share link" uses navigator.share when available, otherwise copies.
 * "Copy link" copies the URL. Both act on exactly the URL the QR encodes.
 */

export const LINK_COPIED_TEXT = 'Link copied';
export const LINK_COPY_ERROR_TEXT = 'Could not copy the link. Select the address and copy it by hand.';
export const LINK_SHARED_TEXT = 'Link shared';
export const LINK_SHARE_ERROR_TEXT = 'Could not share the link. Try "Copy link" instead.';
export const HALF_LINK_WARNING = 'Anyone who gets this link gets this half';

export interface ShareControlsOptions {
  /** Warning shown above the buttons (for example, the half QR warning). */
  warning?: string;
}

/** Copy text to the clipboard. Returns true on success. */
export async function copyText(text: string): Promise<boolean> {
  try {
    const clip = (globalThis as { navigator?: Navigator }).navigator?.clipboard;
    if (clip && typeof clip.writeText === 'function') {
      await clip.writeText(text);
      return true;
    }
  } catch {
    // fall through to the textarea fallback
  }
  return legacyCopy(text);
}

function legacyCopy(text: string): boolean {
  try {
    if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.cssText = 'position: fixed; top: 0; left: 0; opacity: 0;';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** Build the "Share link" and "Copy link" buttons, an optional warning, and a status line. */
export function createShareControls(url: string, options: ShareControlsOptions = {}): HTMLElement {
  const wrap = document.createElement('div');
  wrap.setAttribute('data-share-controls', 'true');
  wrap.style.cssText = 'display: flex; flex-direction: column; align-items: center; gap: 0.5rem; margin-top: 1rem; max-width: 90%; text-align: center;';

  if (options.warning) {
    const warn = document.createElement('div');
    warn.setAttribute('data-share-warning', 'true');
    warn.textContent = options.warning;
    warn.style.cssText = 'color: #f5c842; font-size: 14px;';
    wrap.appendChild(warn);
  }

  const row = document.createElement('div');
  row.style.cssText = 'display: flex; gap: 0.75rem; flex-wrap: wrap; justify-content: center;';

  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('data-share-status', 'true');
  status.style.cssText = 'color: white; font-size: 14px; min-height: 1.2em;';

  const setStatus = (text: string, isError: boolean): void => {
    status.textContent = text;
    status.style.color = isError ? '#f87171' : '#4ade80';
  };


  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.textContent = 'Copy link';
  copyBtn.setAttribute('data-action', 'copy-link');
  copyBtn.className = 'btn-secondary';
  copyBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const ok = await copyText(url);
    if (ok) setStatus(LINK_COPIED_TEXT, false);
    else setStatus(LINK_COPY_ERROR_TEXT, true);
  });

  const shareBtn = document.createElement('button');
  shareBtn.type = 'button';
  shareBtn.textContent = 'Share link';
  shareBtn.setAttribute('data-action', 'share-link');
  shareBtn.className = 'btn-primary';
  shareBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const nav = (globalThis as { navigator?: Navigator }).navigator;
    if (nav && typeof nav.share === 'function') {
      try {
        await nav.share({ url });
        setStatus(LINK_SHARED_TEXT, false);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          status.textContent = '';
        } else {
          setStatus(LINK_SHARE_ERROR_TEXT, true);
        }
      }
      return;
    }
    // No share sheet on this device: copy instead
    const ok = await copyText(url);
    if (ok) setStatus(LINK_COPIED_TEXT, false);
    else setStatus(LINK_COPY_ERROR_TEXT, true);
  });

  row.appendChild(shareBtn);
  row.appendChild(copyBtn);
  wrap.appendChild(row);
  wrap.appendChild(status);
  return wrap;
}
