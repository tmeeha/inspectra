// End-to-end smoke test: drives the app (in an iframe) through every view, plot mode,
// axis and band set for both example sets, and checks messages, boxes and exports.

const out = document.getElementById("out");
let pass = 0, fail = 0;
const log = (s) => { out.textContent += s + "\n"; };
function check(label, ok, detail = "") {
  if (ok) pass++; else fail++;
  log(`${ok ? "ok  " : "FAIL"} ${label}${!ok && detail ? "  — " + detail : ""}`);
}

const maxAbs = (a, b) => Math.max(...Array.from(a, (v, i) => Math.abs(v - b[i])));

const frame = document.getElementById("app");
const loaded = new Promise((r) => frame.addEventListener("load", r));
frame.src = "../index.html";

async function run() {
  await loaded;
  const w = frame.contentWindow, doc = frame.contentDocument;
  for (let i = 0; i < 100 && !w.__app; i++) await new Promise((r) => setTimeout(r, 50));
  const app = w.__app, S = app.S;
  const msg = () => (doc.getElementById("plot-message").hidden ? "" : doc.getElementById("plot-message").textContent);
  const traces = () => (doc.getElementById("plot").data || []).length;
  const set = async (o) => { Object.assign(S, o); await app.refresh(); };

  // ---- glissando example
  await app.loadExample("glis");
  await app.refresh();
  check("glissando example: 4 files, type bowed", S.files.length === 4 && S.rec_type === "bowed", `${S.files.length} ${S.rec_type}`);
  check("pitch box shown, glissandi recognised", !doc.getElementById("tuning_note").hidden &&
    doc.getElementById("tuning_note").innerHTML.includes("Glissandi"));
  let n = 0, bad = [];
  for (const view of ["spec", "notes"]) for (const plot_mode of ["indiv", "mean", "diff"]) for (const x_scale of ["log", "lin"])
    for (const band_set of view === "spec" ? ["zones", "dw", "bark", "curtin4", "curtin5", "none"] : ["zones"])
      for (const err_type of ["se", "ci"]) {
        await set({ view, plot_mode, x_scale, band_set, err_type });
        n++;
        if (msg() || traces() === 0 || !app.last()) bad.push(`${view}/${plot_mode}/${x_scale}/${band_set}/${err_type}: ${msg()}`);
        const csv = app.csvFile().text.split("\n");
        const hdr = view === "notes" ? (plot_mode === "mean" ? '"Series","Note","Frequency_Hz","Level_dB","SE_dB","n"' : '"Series","Note","Frequency_Hz","Level_dB","SE_dB"')
          : '"Frequency_Hz","Level_dB","SE_dB","Series"';
        if (csv[0] !== hdr || csv.length < 10) bad.push(`csv ${view}/${plot_mode}: ${csv[0]} (${csv.length} lines)`);
      }
  check(`${n} plot combinations render with CSV export`, bad.length === 0, bad.slice(0, 5).join(" | "));

  await set({ view: "spec", plot_mode: "indiv", band_set: "zones", x_scale: "log" });
  const csv = app.csvFile().text.trim().split("\n");
  check(`individual spectrum CSV has 4 x grid rows (${csv.length - 1})`, csv.length - 1 === 4 * app.last().a.grid.length);
  // band summary table: one row per recording, one column per zone, values as in the band panel
  const bandTbl = () => doc.querySelector("#band_box table");
  let bt = bandTbl();
  const firstVal = bt && bt.querySelector("tbody td.num").textContent.replace("−", "-");
  const panelVal = app.last().a.sets.zones[0][0].toFixed(1);
  check(`band table: 4 rows x 7 zones, first value ${firstVal} = band panel ${panelVal}`, bt && bt.querySelectorAll("tbody tr").length === 4 &&
    bt.querySelectorAll("thead th").length === 8 && firstVal === panelVal);
  await set({ plot_mode: "mean", band_set: "bark" });
  bt = bandTbl();
  check("band table: group means with ± error, 18 Bark bands", bt && bt.querySelectorAll("tbody tr").length === 2 &&
    bt.querySelectorAll("thead th").length === 19 && /±/.test(bt.textContent));
  await set({ band_set: "none" });
  check("band table hidden when band levels are off", doc.getElementById("band_box").hidden);
  await set({ plot_mode: "indiv", band_set: "zones" });
  await set({ xZoom: [200, 700] });
  check("zoom to 200–700 Hz", Math.abs(app.last().xr[0] - 200) < 1e-9 && msg() === "");
  await set({ xZoom: null });

  // a drag-zoom (Plotly reports the new range in log10 units), then double-click to reset
  const gd = doc.getElementById("plot");
  await w.Plotly.relayout(gd, { "xaxis.range[0]": Math.log10(300), "xaxis.range[1]": Math.log10(900) });
  await app.refresh();
  check(`drag-zoom sets the range (${S.xZoom?.map((v) => v.toFixed(0))})`, S.xZoom && Math.abs(S.xZoom[0] - 300) < 0.01 && Math.abs(S.xZoom[1] - 900) < 0.01);
  gd.dispatchEvent(new w.MouseEvent("dblclick", { bubbles: true }));
  await app.refresh();
  check("double-click resets the zoom", S.xZoom === null);
  // hover readout in the middle of the plot area
  const r = gd.getBoundingClientRect(), sz = gd._fullLayout._size;
  gd.dispatchEvent(new w.MouseEvent("mousemove", { bubbles: true, clientX: r.left + sz.l + sz.w / 2, clientY: r.top + sz.t + 50 }));
  const ro = doc.getElementById("cursor_readout").textContent;
  check(`hover readout: ${ro.slice(0, 70)}…`, /Hz/.test(ro) && /dB/.test(ro) && /zone/.test(ro));

  // smoothing, normalization, FFT size, gate, common pitch range
  for (const o of [{ smooth: "0" }, { smooth: "3" }, { norm_mode: "none" }, { fft_size: "4096" }, { fft_size: "32768" },
    { gate_on: false }, { restrict_pitch: true }, { view: "notes" }]) {
    await set(o);
    check(`settings ${JSON.stringify(o)} render`, !msg() && traces() > 0, msg());
  }
  check("glissando note view uses pitch bins", app.last().glis === true && doc.getElementById("plot").layout.title.text.includes("Glissando"));
  check("common pitch range reported", doc.getElementById("tuning_note").innerHTML.includes("common pitch range"));

  // microphone calibration: upload through the file input, then remove it
  await set({ view: "spec", plot_mode: "indiv", smooth: "12", norm_mode: "none", fft_size: "16384", gate_on: true, restrict_pitch: false });
  const before = Array.from(app.last().a.mat[0]);
  const calText = await (await fetch("fixtures/mic_calibration.txt")).text();
  const dt = new w.DataTransfer();
  dt.items.add(new w.File([calText], "mic_calibration.txt", { type: "text/plain" }));
  const calInput = doc.getElementById("cal_input");
  calInput.files = dt.files;
  calInput.dispatchEvent(new w.Event("change", { bubbles: true }));
  for (let i = 0; i < 100 && !S.cal; i++) await new Promise((r) => setTimeout(r, 50));
  await app.refresh();
  const calStatus = doc.getElementById("cal_status").textContent;
  check(`calibration uploaded: ${calStatus.slice(0, 60)}…`, S.cal && S.cal.n === 256 && /256 points/.test(calStatus) &&
    !doc.getElementById("cal_remove").hidden && /mic calibration/.test(doc.getElementById("settings_summary").textContent));
  const after = Array.from(app.last().a.mat[0]);
  const k = app.last().a.grid.findIndex((f) => f >= 4000);
  check(`calibration shifts the absolute curve (+${(after[k] - before[k]).toFixed(2)} dB near 4 kHz)`,
    !msg() && Math.abs(after[k] - before[k] - 3.8) < 0.15 && Math.abs(after[0] - before[0] - 0.6) < 0.15);
  await app.loadExample("impact");
  await app.refresh();
  check("calibration kept when new files are opened", S.cal && S.cal.n === 256 && !msg());
  await app.loadExample("glis");
  await app.refresh();
  await set({ norm_mode: "none" });
  doc.getElementById("cal_remove").click();
  await app.refresh();
  check("calibration removed", !S.cal && doc.getElementById("cal_remove").hidden && maxAbs(app.last().a.mat[0], before) < 1e-9);
  await app.loadCalibration("bad.txt", "no numbers here");
  check("unusable calibration file is rejected", !S.cal && /not recognised/.test(doc.getElementById("toasts").textContent));
  await set({ norm_mode: "inband" });

  // validation messages
  await set({ view: "spec", plot_mode: "diff", ref: S.ref, cmp: S.ref });
  check("same A and B groups gives a message", msg().includes("two different groups"), msg());
  await set({ plot_mode: "indiv", visible: [] });
  check("no visible layers gives a message", msg().includes("Select at least one audio layer"), msg());
  await set({ visible: S.files.map((f) => f.name) });

  // exports
  for (const fmt of ["png", "svg", "pdf"]) {
    const f = await app.chartFile(fmt);
    const size = f.blob ? f.blob.size : f.url.length;
    check(`chart export ${fmt}: ${f.name}, ${(size / 1024).toFixed(0)} kB`, size > 20000 && f.name.endsWith("." + fmt));
  }

  // ---- synthetic scales (held notes, two groups 20 cents apart): bowed, not glissandi
  const names = ["synth_before_semitones_1.wav", "synth_before_semitones_2.wav", "synth_after_semitones_1.wav", "synth_after_semitones_2.wav"];
  const items = await Promise.all(names.map(async (name) => {
    const buf = await (await fetch("fixtures/" + name)).arrayBuffer();
    return { name, size: buf.byteLength, buf };
  }));
  await app.loadFiles(items);
  await set({ view: "notes" });
  const tnote = doc.getElementById("tuning_note");
  check("scales: type bowed, held notes, tuning check with offset warning", S.rec_type === "bowed" && app.last().glis === false &&
    tnote.innerHTML.includes("Pitch offset") && tnote.innerHTML.includes("differ in average pitch"), tnote.textContent.slice(0, 120));
  check("scales: note-level view titled Note Levels", doc.getElementById("plot").layout.title.text.includes("Note Levels"));

  // ---- recording from a microphone: count-in, review, keep / redo / discard.
  // A stand-in recorder replaces the microphone, and the count-in is shortened to 1 s.
  log("");
  await recordingTests();                              // leaves the glissando set plus two recordings

  // ---- taps example
  await app.loadExample("impact");
  await app.refresh();
  check("taps example: type impact, defaults reset", S.rec_type === "impact" && S.smooth === "24" && S.plot_mode === "indiv");
  await app.refresh();
  const dmp = doc.getElementById("damping_box");
  check("damping table shows A0, B1−, B1+", !dmp.hidden && /A0/.test(dmp.innerHTML) && /B1−/.test(dmp.innerHTML) && /B1\+/.test(dmp.innerHTML));
  for (const o of [{ exp_db: 0 }, { trig_db: -12 }, { skip_clipped: false }, { x_scale: "lin" }, { plot_mode: "mean" }]) {
    await set(o);
    check(`taps ${JSON.stringify(o)} render`, !msg() && traces() > 0, msg());
  }
  check("pitch box hidden for taps", doc.getElementById("tuning_note").hidden);

  // ---- synthetic taps: two replicates (group mean row) and one with a ringing string
  const tapFiles = [["synth_taps_1.wav", "synth_taps_r1.wav"], ["synth_taps_double.wav", "synth_taps_r2.wav"],
    ["synth_taps_string_clipped.wav", "string_taps_r1.wav"]];
  const tapItems = await Promise.all(tapFiles.map(async ([src, name]) => {
    const buf = await (await fetch("fixtures/" + src)).arrayBuffer();
    return { name, size: buf.byteLength, buf };
  }));
  await app.loadFiles(tapItems);
  await app.refresh();
  const tbl = doc.querySelector("#damping_box table");
  check("damping table: 3 columns per mode, group mean row",
    tbl && tbl.querySelectorAll("thead tr:nth-child(2) th").length === 9 && !!tbl.querySelector(".mean-row"),
    tbl ? tbl.textContent.slice(0, 200) : "no table");
  async function recordingTests() {
    // the app only offers recording in a secure context, so the tests need one too
    if (!(w.isSecureContext && w.navigator.mediaDevices?.getUserMedia && w.AudioWorklet)) {
      log("recording tests skipped: serve the tests from http://localhost or https (recording needs a secure context)");
      return;
    }
    const helpText = doc.getElementById("rec-help").textContent;
    check("record help mentions the count-in and the listen-back", /5-second count-in/.test(helpText) &&
      /kept only after you have listened/.test(helpText), helpText.slice(0, 80));

    class FakeRecorder {
      constructor(o) { Object.assign(this, o, { chunks: [], samples: 0, peak: 0, clipped: false, fs: 48000 }); FakeRecorder.last = this; }
      async start() { this.live = true; return { processing: false, label: "Stand-in microphone" }; }
      go() { this.armed = false; this.samples = 0; this.peak = 0; this.clipped = false; }
      cancel() { this.live = false; this.cancelled = true; }
      stop() { this.live = false; return { x: this.take ?? new Float32Array(0), fs: this.fs, peak: this.peak, clipped: this.clipped }; }
      // played into the app as if the worklet had sent it
      play(secs, peak = 0.5) {
        this.take = Float32Array.from({ length: Math.round(secs * this.fs) }, (_, i) => peak * Math.sin((2 * Math.PI * 220 * i) / this.fs));
        this.samples = this.take.length; this.peak = peak; this.clipped = peak >= 0.999;
        this.onLevel?.(peak, this.clipped);
      }
    }
    app.rec.setRecorder(FakeRecorder);
    app.rec.setCountSecs(1);
    const btn = doc.getElementById("rec-btn"), nameBox = doc.getElementById("rec-name");
    const reviewInfo = () => doc.getElementById("rec-review-info").textContent;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const untilState = async (s) => { for (let i = 0; i < 100 && app.rec.state() !== s; i++) await wait(50); return app.rec.state(); };

    await app.loadExample("glis");                       // record into an open set of 4 files
    await app.refresh();
    const nFiles = S.files.length;
    nameBox.value = "violin9_after_glissando";

    // count-in: the microphone is open and metered, but nothing is kept yet
    btn.click();
    check(`count-in starts (state ${await untilState("count")})`, app.rec.state() === "count");
    check("count-in: button offers Cancel, meter shown, name and device locked",
      /Cancel/.test(btn.textContent) && !doc.getElementById("rec-live").hidden && doc.getElementById("rec-review").hidden &&
      nameBox.disabled && doc.getElementById("rec-device").disabled, btn.textContent);
    check("count-in: the remaining seconds are shown", /starts in \d/.test(doc.getElementById("rec-time").textContent),
      doc.getElementById("rec-time").textContent);
    check("count-in: the stand-in recorder was armed, so nothing is kept", FakeRecorder.last.armed === true);
    btn.click();
    check("count-in cancelled: back to idle, microphone released, no file added",
      app.rec.state() === "idle" && FakeRecorder.last.cancelled === true && S.files.length === nFiles &&
      /Record/.test(btn.textContent) && doc.getElementById("rec-live").hidden);

    // a full take: count in, play, stop, and review it before anything is analysed
    btn.click();
    await untilState("rec");
    check(`count-in ends and recording starts (state ${app.rec.state()})`, app.rec.state() === "rec" &&
      FakeRecorder.last.armed === false && /Stop/.test(btn.textContent) && btn.classList.contains("recording"));
    FakeRecorder.last.play(3.5, 0.5);
    btn.click();
    await untilState("review");
    check(`stop offers the take for review (state ${app.rec.state()})`, app.rec.state() === "review" &&
      !doc.getElementById("rec-review").hidden && btn.hidden && !!app.rec.pending());
    check(`review shows name, length and peak: "${reviewInfo().slice(0, 60)}…"`,
      /violin9_after_glissando_1\.wav/.test(reviewInfo()) && /3\.5 s/.test(reviewInfo()) && /-6\.0 dBFS/.test(reviewInfo().replace("−", "-")),
      reviewInfo());
    check("review: nothing is added to the files until it is kept", S.files.length === nFiles);
    nameBox.value = "violin9_before_glissando";
    nameBox.dispatchEvent(new w.Event("input", { bubbles: true }));
    check("review: renaming updates the file name on offer", /violin9_before_glissando_1\.wav/.test(reviewInfo()), reviewInfo());
    // the take can be listened to: the cued blob is a real 24-bit WAV of the right length
    doc.getElementById("rec-play").click();              // autoplay may be blocked; the state must survive either way
    const cued = await (await w.fetch(app.rec.pending().url)).arrayBuffer();
    const head = String.fromCharCode(...new Uint8Array(cued, 0, 4));
    check(`review: the play button cues a ${(cued.byteLength / 1024).toFixed(0)} kB WAV, review still open`,
      head === "RIFF" && cued.byteLength === 44 + 3.5 * 48000 * 3 && app.rec.state() === "review" &&
      doc.querySelector("#rec-play svg") !== null, `${head} ${cued.byteLength}`);

    // record again throws the take away and counts in afresh
    doc.getElementById("rec-again").click();
    check("record again: the take is dropped", app.rec.pending() === null && S.files.length === nFiles);
    check(`record again: counting in once more (state ${await untilState("count")})`, app.rec.state() === "count");
    await untilState("rec");
    FakeRecorder.last.play(2, 0.25);
    btn.click();
    await untilState("review");
    doc.getElementById("rec-discard").click();
    check("discard: back to idle with nothing kept", app.rec.state() === "idle" && app.rec.pending() === null &&
      S.files.length === nFiles && /discarded/i.test(doc.getElementById("toasts").textContent));

    // keep: the take joins the open files and is analysed like any other recording
    btn.click();
    await untilState("rec");
    FakeRecorder.last.play(4, 0.5);
    btn.click();
    await untilState("review");
    doc.getElementById("rec-keep").click();
    for (let i = 0; i < 100 && S.files.length === nFiles; i++) await wait(50);
    await app.refresh();
    const kept = S.files[S.files.length - 1];
    check(`keep: ${kept.name} added (${S.files.length} files), marked as recorded, 24-bit WAV at 48 kHz`,
      S.files.length === nFiles + 1 && kept.name === "violin9_before_glissando_1.wav" && kept.recorded === true &&
      kept.audio.fs === 48000 && kept.audio.bits === 24 && kept.audio.x.length === 4 * 48000, `${kept.name} ${kept.audio?.fs}`);
    check("keep: the recording has a save button and is analysed with the rest", !msg() && traces() > 0 &&
      !!app.last()?.a.names.includes(kept.name) && doc.querySelectorAll("#file_toggles .save-btn").length === 1 &&
      app.rec.state() === "idle", `${msg()} ${traces()} traces, ${app.last()?.a.names.length} active`);

    // a second take with the same name becomes replicate 2 and joins the same group
    btn.click();
    await untilState("rec");
    FakeRecorder.last.play(4, 0.5);
    btn.click();
    await untilState("review");
    check("a second take is offered as replicate 2", /violin9_before_glissando_2\.wav/.test(reviewInfo()), reviewInfo());
    doc.getElementById("rec-keep").click();
    for (let i = 0; i < 100 && S.files.length === nFiles + 1; i++) await wait(50);
    await app.refresh();
    const groups = app.last()?.a.grp ?? [];
    const grp = groups.filter((g) => g === "violin9_before_glissando").length;
    check(`replicate 2 shares replicate 1's group (${grp} files in violin9_before_glissando)`,
      S.files.length === nFiles + 2 && grp === 2, groups.join(","));

    // a take under half a second is refused outright
    btn.click();
    await untilState("rec");
    FakeRecorder.last.play(0.2, 0.5);
    btn.click();
    await wait(200);
    check("a take under 0.5 s is refused, not offered for review", app.rec.state() === "idle" && app.rec.pending() === null &&
      S.files.length === nFiles + 2 && /too short/.test(doc.getElementById("toasts").textContent));

    // the size limit stops a recording on its own and still offers it for review
    btn.click();
    await untilState("rec");
    FakeRecorder.last.play(5, 0.5);
    FakeRecorder.last.onFull();
    await untilState("review");
    check("the file-size limit stops the recording and offers it for review",
      app.rec.state() === "review" && !!app.rec.pending() && /MB file limit/.test(doc.getElementById("toasts").textContent));
    doc.getElementById("rec-discard").click();
    app.rec.setRecorder(null); app.rec.setCountSecs();
    check("the real recorder and count-in are restored", app.rec.countSecs() === 5 && app.rec.state() === "idle");
  }

  frame.style.height = "1400px";
  w.scrollTo(0, doc.getElementById("damping_box").getBoundingClientRect().top + w.scrollY - 300);

  log(`\nDONE ${pass} passed, ${fail} failed`);
}
run().catch((e) => { log("ERROR " + e.stack); log("DONE with error"); });
