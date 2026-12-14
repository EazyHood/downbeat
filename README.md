# Downbeat

**Follow a QNX SDP 8.0 startup stall from its timestamp to the exact line of the buildfile.** Downbeat prepares probe pairs for internal `waitfor` commands, reads the resulting records and checks a wait-time budget. The browser and terminal share one offline analysis engine.

[Open the workbench](https://eazyhood.github.io/downbeat/) · [Try the 12-minute codelab](https://eazyhood.github.io/downbeat/lab.html) · [C producer](fixture/db-ready.c) · [Tests](tests)

## Why this exists

A display process needs four resources. A script launches one producer, waits for its path and only then starts the next producer. Fonts spend part of startup waiting for a panel they never use. Launching all four independent producers first lets their work overlap. Every readiness check still runs before the consumer. All four timeouts remain 1.5 seconds.

| Revision | Starts | 95th percentile of summed waits | 550 ms limit |
| --- | ---: | ---: | --- |
| [Serial](examples/serial.build) · [Log](examples/serial.log) | 24 | 1,254.314 ms | Fail |
| [Overlap](examples/overlap.build) · [Log](examples/overlap.log) | 24 | 449.015 ms | Pass |

These numbers come from a **controlled Windows x64 host experiment**. The recorder actually spawned four C processes with programmed delays, observed file creation in a new temporary directory and polled at 100 ms. It alternated revision order across pairs. The measured difference of 805.299 ms describes only the intervals around those four waits on that host. The host fixture models a startup dependency pattern. No QNX board, target binary or complete board boot was measured. The target procedure below is provided for replication with a development image.

## Try it in two minutes

1. Open [docs/index.html](docs/index.html) in a current browser. A local checkout works by double-clicking the file. There is no package install, account or upload.
2. Click **Baseline**, then choose the fonts row. The inspector shows the original line, the wait distribution and the timeout. Arrow keys move between rows.
3. Select **Compare**. Switch the source selector between revisions to see what moved. The timeline shows an actual median-total run for each revision. The headline P95 uses all runs.
4. Change the budget to 449, then 550. Export a report. Try **Open run** with a source from one revision and a log from the other. Downbeat should refuse that pair.
5. Open the [codelab](docs/lab.html) to try different startup orders, add a dependency and see when reordering alone is insufficient.

## Terminal and CI

Use Node.js 20+ in the repository root. The CLI and tests use the standard library.

```sh
node --test
node bin/downbeat.js report examples/serial.build examples/serial.log --budget 550
node bin/downbeat.js compare examples/serial.build examples/serial.log examples/overlap.build examples/overlap.log --budget 550
node bin/downbeat.js instrument examples/serial.build timed.build
node bin/downbeat.js markers examples/serial.log
```

The first report intentionally returns **2**. Run the commands separately if your shell stops on errors. The comparison returns **0**. Instrumentation creates a new file and refuses to overwrite an existing one. The marker reader also accepts ordinary QNX timestamp output without Downbeat labels.

| Exit | Meaning |
| ---: | --- |
| 0 | Analysis succeeded and the supplied limit, if any, was met |
| 1 | Invalid command, source or capture |
| 2 | Wait total P95 exceeded the limit |
| 3 | Resource occurrences or timeouts changed between revisions |

For a CI check, retain the JSON result and the process exit status. A comparison applies the budget to the **candidate** and gives incomparability priority over the budget status. Independently check that the resources became usable. An early return, a near-timeout and a working service have different meanings.

## Collect fresh host evidence

Use any C11 compiler with CMake 3.19+ or the built-in timer variant. Use a new output directory for each recording.

```sh
cmake -S fixture -B out -DCMAKE_BUILD_TYPE=Release
cmake --build out --config Release
```

Windows with a multi-configuration generator

```powershell
node tools/measure.js out/Release/db-ready.exe 24 capture
```

Linux or macOS with a single-configuration generator

```sh
node tools/measure.js out/db-ready 24 capture
```

Without a compiler, use `node tools/measure.js --js 4 capture-timers` to exercise the same reader with asynchronous host timers. That mode does not start C processes. In either case, load both original files from `examples/` and the two new logs from the output directory, or use the CLI. Measurements vary with load and process startup cost. The fixture accepts only the supplied workload pattern and never executes an imported buildfile.

## Use a QNX 8 development image

Follow [step 5 of the codelab](https://eazyhood.github.io/downbeat/lab.html#board) with a working QNX SDP 8.0 development image. The sample `.build` files are **fragments**. Preserve your board-specific bootstrap, dynamic loader, console, libraries and image flags. For the optional sample workload, compile the C fixture for your target. The QNX branch uses `shm_open` with a leading slash so each marker is visible in `/dev/shmem`. For an existing script, use your own paths and omit the fixture.

Run **Instrument** on the original. The output places foreground `/proc/boot/timestamp -f /dev/shmem/downbeat.log` calls on either side of each supported wait. Make sure the utility and dependencies are included and that shared memory is writable. Collect the text log before resetting the development target. Append complete runs in order and pair each batch with the exact original used to generate its probes.

Probe execution adds overhead. Compare like-for-like builds under the same conditions. Confirm that every consumer has its real prerequisites before moving any producer. Check startup again without probes and measure the user-visible milestone separately.

## Contract and limits

- One inline `[+script]` block or one standalone startup script. Use simple absolute literal paths, one command per line and optional timeouts in seconds with at most one decimal digit. The default is 5 s. External wait utilities and `reopen` are outside scope. This deliberately narrow reader does not expand variables, includes or macros.
- UTF-8 input, LF or CRLF. Review up to 160 waits, 2,000 complete runs, 1.5 million source characters and 8 million log characters, each file under 12 MB. Exported reports include paths. Keep private logs and source local.
- Each label holds a 32-bit FNV-1a fingerprint of the newline-normalized source without the initial BOM, an original line number and IN or OUT. This catches accidental source mix-ups. It cannot authenticate a capture.
- Downbeat expects one complete timestamp per line. It rejects missing, duplicated, malformed or out-of-order tagged records and decreasing time inside a run. A clock restart is allowed between complete runs. A wholly absent run leaves no evidence. Check the run count against your test plan.
- Elapsed times are computed in integer microseconds. P50 and P95 use nearest ranks on the per-run sum of waits. The separate span includes gaps between waits. The timeline uses one real run at the median total. Distributions over 52 runs show consecutive group maxima.
- Matching uses path plus occurrence. A change in timeout or resource count suppresses aggregate savings. Review changes in meaning or ordering manually. Near-limit means at least 95% of a positive timeout. Only a separate readiness check can establish success.
- The codelab uses a simplified deterministic model. The workbench reads actual timestamps. The distinction is visible in both views.

## Primary references

The implementation follows the QNX 8 documentation for [mkifs startup commands](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/m/mkifs.html), [timestamp output](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/t/timestamp.html), [wait placement](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.fastboot/topic/fb_consider_waitfor_placement.html) and [shared memory paths](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/s/shm_open.html).

## Authorship and licensing

EazyHood directed the project and the focus on reproducing, correcting and measuring a real scheduling failure. OpenAI Codex assisted with implementation, tests, interface, documentation and demo production. The runtime uses deterministic local code. No generative service is required.

Original code and documentation are [MIT licensed](LICENSE). The bundled IBM Plex Sans and Mono fonts carry their own [Sans](docs/fonts/sans-LICENSE.txt) and [Mono](docs/fonts/mono-LICENSE.txt) SIL Open Font Licenses. This independent project is unaffiliated with QNX.
