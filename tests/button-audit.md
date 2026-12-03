# Button Audit - T13

Every button produces a visible effect within 300ms, even if data is loading or storage fails.

## Audit Table

| Screen | Button | Visible Effect (<300ms) | Notes |
|--------|--------|-------------------------|-------|
| **Cut** | "Cut the Stick" | Button text → "Generating..." | Form submission handler runs synchronously |
| **Accept** | "Scan Offer QR" | Shows camera view | Camera API call, shows video element |
| **Accept** | "Cancel" (scan) | Returns to scan prompt | Stops camera, re-renders prompt |
| **Accept** | "Accept this offer" | Button text → "Accepting..." | Acceptance handler runs synchronously |
| **Complete** | "View Stock (keep)" | Shows stock half canvas + QR | Renders canvas and QR code |
| **Complete** | "Copy stock link" | Button text → "Copied!" | clipboard.writeText, button feedback |
| **Complete** | "Save stock image" | Shows download filename | Downloads PNG via anchor element |
| **Complete** | "Copy foil link" | Button text → "Copied!" | clipboard.writeText, button feedback |
| **Complete** | "Save foil image" | Shows download filename | Downloads PNG via anchor element |
| **Complete** | "Done" | Navigates to home | Location.hash update |
| **Complete** | "Paste link" (fallback) | Shows textarea + Load button | UI change, no async work |
| **Complete** | "Load" (paste fallback) | Processes link or shows error | Synchronous decode attempt |
| **Complete** | "View seam" (stock) | Enters fullscreen seam mode | Shows fullscreen half canvas |
| **Match** | "Scan other half QR" | Shows camera view | Camera API call, shows video element |
| **Match** | "Cancel" (scan) | Returns to match prompt | Stops camera, re-renders prompt |
| **Match** | "Verify Match" | Shows "Verifying..." then result banner | Handler runs synchronously, banner appears |
| **Match** | "Paste link" (fallback) | Shows textarea + Load button | UI change, no async work |
| **Match** | "Load" (paste fallback) | Processes link or shows error | Synchronous decode attempt |
| **Forge** | Each attack button | Shows "Running attack..." in result area | Handler runs synchronously before async work |
| **Forge** | "Reset" | Shows "Resetting..." in status line | Handler runs synchronously |

## Handler Registration

All handlers are registered **synchronously** before any `await`:

- **Cut screen**: Handler attached before any async work (no init delays)
- **Accept screen**: Handler attached before camera/crypto (no init delays)
- **Complete screen**: Handlers attached immediately in `renderCompleteScreen()`
- **Match screen**: Handlers attached BEFORE `autoLoadMyHalf()` await (line ~40)
- **Forge screen**: Handlers attached BEFORE `loadDemoStick()` await (line ~65)

## Storage Failure Handling

### Match Screen
- **Init error**: Shows error in `#init-status` and `#status-line` (red text)
- **Timeout**: 5-second Promise.race with message "Storage is blocked or slow. Close other tabs and reload."
- **Button guard**: If clicked before data ready, shows "Still loading, one moment..."

### Forge Screen
- **Init error**: Shows error in `#init-status` and `#status-line` (red text)
- **Timeout**: 5-second Promise.race with message "Demo stick generation timeout"
- **Button guard**: If clicked before demoStick ready, shows "Still loading, one moment..."
- **Memory-only keys**: All `generateKeypair()` calls pass `skipStorage: true` to avoid IndexedDB writes

### Cut Screen
- No init delay (handlers registered immediately)
- If `generateKeypair()` fails during cut, button shows error in result area

### Accept Screen
- No init delay (handlers registered immediately)
- If `generateKeypair()` or storage fails during accept, button shows error in result area

## Status Lines

Permanent status indicators at bottom of Match and Forge screens:

```html
<div id="status-line" style="border-top: 1px solid #5a3a1a; padding: 0.5rem; text-align: center;">
  Ready
</div>
```

States:
- "Ready" (green/neutral)
- "Still loading, one moment..." (yellow)
- "Storage is blocked..." (red)
- "Could not create demo..." (red)

## Tests

See `tests/button-audit.test.ts` for DOM presence tests.
See `tests/storage-failure.test.ts` for mocked IndexedDB failure tests.

## Responsive

All buttons render correctly at 375px width, no horizontal scroll.
