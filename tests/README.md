# Tests

Both tests run in a browser.

## Comparison with the R app: `tests/test.html`

`make_reference.R` runs the R app's analysis functions (from `../inspectra_r/R`) on the
example recordings and on synthetic test files, and saves the results to
`fixtures/reference.json`. `test.html` runs the JavaScript analysis on the same files and
compares the results.

```
Rscript tests/make_reference.R      # only needed when the R code or the fixtures change
```

`DAMPING_RANGES` in `js/config.js` counts as R code for this purpose: it is where the
damping table looks for A0, B1− and B1+, and `make_reference.R` takes the same ranges from
the R app's `regions_cfg`. After changing one, make the same change in
`../inspectra_r/R/config.R` and regenerate, or the damping checks will compare the two apps'
different ranges and fail. `REGIONS`, the shaded bands on the plot, is display only and can
be changed freely.

then open `tests/test.html`. It covers WAV reading (8/16/24/32-bit
integer, 32-bit float, stereo, 3-channel extensible, 48 kHz), Welch spectra with gating
and pitch-range exclusion, tap detection (double hits, clipped taps, file edges), mode
damping, the ringing-string check, all band sets, smoothing and normalization, pitch
tracking, tuning offset, pitch range, note levels, group statistics, t quantiles, axis
breaks, note names, group names and recording-type keywords.

It also covers the recorder, which has no R counterpart: `Recorder.onChunk()` is driven
directly (the audio graph needs a microphone, the block handler does not) to check that the
count-in meters levels without keeping any, that `go()` drops whatever came before it, that
clipping latches and that the file-size limit stops the take; and `encodeWav24()` is read
back with `readWav()` to check the round trip to 24-bit and the clamping of out-of-range
samples.

Results agree to about 1e-9 or better. The one exception is smoothed curves of synthetic
pure tones, which may differ by up to about 1e-4 dB: R's smoothing (a difference of running
sums) is itself that far from the exact value there, while the JavaScript version uses a
compensated sum.

## End-to-end test: `tests/e2e.html`

Opens the app in a frame, loads both example sets and goes through every view, plot mode,
axis, band set and error type, the main analysis settings, the validation messages,
zooming, the hover readout, the pitch box, the damping table, uploading and removing a
microphone calibration file, and the PNG, SVG, PDF and CSV exports.

It also drives the whole recording flow: the count-in and cancelling it, stopping into the
review panel, renaming and playing back the take, Record again, Discard, Keep (with the
replicate numbering and grouping that follow), a take too short to keep, and the file-size
limit stopping a recording on its own. A stand-in recorder replaces the microphone through
`__app.rec.setRecorder()`, and `__app.rec.setCountSecs()` shortens the count-in to a second,
both of which the test puts back afterwards. The app only offers recording in a secure
context, so serve the tests over `http://localhost` (or https); from `file://` the recording
checks are skipped with a note rather than failed.
