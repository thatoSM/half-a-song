# half a song: hesitation test

A test, not the game. Shape a melody for three minutes, then decide whether to delete it.

**Play:** https://thatosm.github.io/half-a-song/  
**Results (this device only):** https://thatosm.github.io/half-a-song/results/

## How it works

- A line of instructions shows until the first note. A faint line along the bottom edge shows how far through the three minutes you are.
- Tap or drag on the black screen. Left to right is time, up and down is pitch. Tap a note again to remove it.
- Every note snaps to C major pentatonic, so nothing clashes. Echo, chords, bass, harmony and sparkle join over time.
- The three minutes start at the first touch and pause while the page is in the background.
- Then: **Delete your melody forever**, or the smaller **keep it**. **Hear it again** plays it back first.

## What is recorded

Stored in the browser's `localStorage`, never sent anywhere:

- milliseconds from the buttons appearing to the press
- which button was pressed (empty if the player left without pressing)
- whether they replayed the melody first

No accounts, server, cookies, analytics or personal data. The player is shown none of it. `/results/` is unlinked but not protected: anyone who knows the address can open it, and sees only their own device's numbers.

Presses in the first half second after the buttons appear are ignored, so a finger still tapping does not delete by accident.

The test depends on players not knowing it is a test. This README is public and says so.

## Run the check

```
npm ci
npx playwright install chromium
npm test
```

## Licences

The page itself ships **no third-party code, fonts, images or audio**. All sound is generated with the browser's Web Audio API. Tone.js is not used.

| Used for | Package | Licence |
|---|---|---|
| Testing only | playwright, playwright-core | Apache-2.0 |
| CI only | actions/checkout, actions/setup-node | MIT |
