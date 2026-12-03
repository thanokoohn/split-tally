# Split Tally v2 - Phone Testing Guide

This guide explains how to test the two-party handshake on two real phones over HTTPS. The camera scanning feature requires HTTPS to work on real devices.

## Prerequisites

- Two phones (iOS or Android, with modern browsers)
- Both phones on the same WiFi network or internet
- Split Tally built and deployed to an HTTPS endpoint

## Production Build

```bash
npm run build
```

This generates optimized assets in `dist/` with the app ready for deployment.

## HTTPS Testing Options

**Important**: All tunnel or hosting steps require the owner's approval first. Do not use ngrok, Cloudflare Tunnel, or any hosting service without explicit permission.

Choose one option to serve the **built `dist/` folder** (never the dev server) over HTTPS:

### Option A: ngrok (Simplest)

**Install ngrok** (if not already installed):
```bash
# macOS/Linux
brew install ngrok

# Windows
choco install ngrok

# Or use npx (no installation needed)
npx ngrok
```

**Serve the built app locally**:
```bash
npx serve dist -p 5173
```

**Run ngrok tunnel** (requires owner's approval):
```bash
ngrok http 5173
```

ngrok will output an HTTPS URL like:
```
https://abc123.ngrok.io
```

Copy this URL and open it on both phones.

### Option B: Cloudflare Tunnel (requires owner's approval)

**Install cloudflared**:
```bash
# macOS
brew install cloudflare/cloudflare/cloudflared

# Windows
choco install cloudflared

# Or download from https://github.com/cloudflare/cloudflared
```

**Serve the built app**:
```bash
npx serve dist -p 5173
```

**Run the tunnel** (requires owner's approval):
```bash
cloudflared tunnel --url http://localhost:5173
```

Cloudflare will output an HTTPS URL.

### Option C: GitHub Pages (Requires Deployment, requires owner's approval)

Deploy `dist/` to GitHub Pages:
```bash
# 1. Push to repo
git add dist/
git commit -m "Deploy v2 to GitHub Pages"
git push origin main

# 2. Enable GitHub Pages on gh-pages branch
# 3. Use GitHub Actions to deploy:
#    - Create .github/workflows/deploy.yml
#    - On push, build and deploy dist/ to gh-pages branch
```

Access via `https://<username>.github.io/<repo>/`.

## Exact Testing Steps

### 1. Build and serve locally

```bash
npm run build
npx serve dist -p 5173
```

### 2. Create HTTPS tunnel

```bash
npx ngrok http 5173
# Or use Cloudflare Tunnel / GitHub Pages
```

Copy the HTTPS URL (e.g., `https://abc123.ngrok.io`)

### 3. Phone A (Creditor - Cut the Stick)

1. Open the HTTPS URL in browser
2. Navigate to **Cut** screen (should be default home)
3. Fill in the form:
   - **Amount**: `10`
   - **Currency**: `USD`
   - **Memo**: `Coffee`
   - **Creditor (you)**: `Alice`
   - **Debtor (them)**: `Bob`
4. Tap **"Cut the Stick"**
5. See offer QR code fullscreen
6. Keep the QR visible on screen

### 4. Phone B (Debtor - Accept the Offer)

1. Open the same HTTPS URL in browser
2. Navigate to **Accept** screen (or manually set hash to `#accept`)
3. Tap **"Scan QR Code"**
4. Grant camera permission when prompted
5. Point camera at Phone A's offer QR code
6. Phone B should decode the QR and show:
   - Offer details (amount, currency, memo, creditor, debtor)
   - **"Accept"** button
7. Tap **"Accept"**
8. See acceptance QR code fullscreen
9. Keep the QR visible on screen

### 5. Phone A (Creditor - Complete the Stick)

1. Tap **"Scan Acceptance QR"** (or similar button)
2. Grant camera permission
3. Point camera at Phone B's acceptance QR code
4. Phone A should:
   - Decode the QR
   - Show **crack animation** ✓
   - Play **crack sound** (optional, may be muted)
   - Show **"✓ Stick Complete"** message
   - Display **"Show My Half (QR)"** and **"Go to Match"** buttons

### 6. Match the Halves (Either Phone)

**On either phone or both**:

1. Navigate to **Match** screen (or manually set hash to `#match`)
2. See auto-loaded halves (if completed on this phone) OR manually load:
   - **"Load Stock Half"** → scan Phone A's stock half QR
   - **"Load Foil Half"** → scan Phone B's foil half QR
3. Once both loaded, tap **"Verify"**
4. See:
   - **"✓ Verified"** banner (green)
   - **Snap animation** (halves slide together)
   - **Snap sound** (optional)
5. Tap **"Enter Seam Mode"**
6. See **unified stick** fullscreen with **seam glow** (green line between halves)
7. **Place two phones edge-to-edge vertically** to simulate the unified stick
8. Tap to exit seam mode

### 7. Forge Lab Demo (Optional)

1. Navigate to **Forge Lab** (from Match screen, tap "Visit Forge Lab" or hash `#forge`)
2. See demo stick: **"Hackathon Bounty - 100 USD from Alice to Bob"**
3. Click each attack button:
   - **"Change Amount"** → see red banner "✗ Not a match, step 1: ..."
   - **"Remove Acceptance"** → see step 3 failure
   - **"Change Creditor Sig After Acceptance"** → see step 3 failure
   - **"Honest Pair (passes all checks)"** → see green banner "✓ Verified"
4. Observe:
   - Each attack displays **step number** and **reason**
   - Halves are **visibly misaligned** on failure
   - Text is safe (no HTML injection risk)

## Expected Results

### Success Criteria

- ✓ Camera scanning works on both phones (requires HTTPS)
- ✓ Phone A creates offer and displays QR
- ✓ Phone B scans offer, accepts, displays acceptance QR
- ✓ Phone A scans acceptance, sees crack animation
- ✓ Both phones can load halves and verify (match succeeds)
- ✓ Seam mode shows unified stick
- ✓ Forge Lab demo catches all attacks

### If Something Fails

1. **Camera permission denied**
   - iOS: Settings → Safari → Camera → allow
   - Android: Chrome → Settings → Permissions → Camera → allow

2. **QR scan fails**
   - Ensure QR is fully visible and well-lit
   - Brightness may need adjustment
   - Try scanning from 15–30 cm away

3. **ngrok URL resets**
   - ngrok free tier resets after 2 hours
   - Run `ngrok http 5173` again to get new URL

4. **HTTPS certificate warning**
   - ngrok, Cloudflare, and GitHub Pages use valid certificates
   - iOS/Android may warn on first connect; tap "Proceed" or "Advanced"

5. **Network issues**
   - Ensure both phones are on same WiFi or both have internet
   - Test by pinging ngrok/Cloudflare URL from both phones

## Troubleshooting Checklist

- [ ] Both phones can reach HTTPS URL (open in browser first)
- [ ] Camera permission granted on both phones
- [ ] QR codes are fully visible and well-lit
- [ ] ngrok/Cloudflare tunnel is still active
- [ ] No browser errors in console (F12 → Console)
- [ ] JavaScript enabled in both browsers
- [ ] No ad-blocker or VPN blocking the site

## Notes

- **Demo data only**: This is a learning tool. Do not use for real debt records.
- **No persistent storage**: Halves are stored only in IndexedDB; closing the browser clears them.
- **No server backend**: All logic runs on-device; no data is uploaded.
- **Camera scanning requires HTTPS**: Works on `localhost` for desktop, but phones require HTTPS (ngrok, Cloudflare, etc.).

## Next Steps

After successful phone testing:

1. Document any issues found
2. Note any performance observations (slow scanning, animation lag)
3. Test with different browsers (Safari, Chrome) if possible
4. Try seam mode on two devices side-by-side for the full experience
