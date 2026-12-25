# NMR shift tables (nmrdb.js)

`nmrdb.js` holds the 1H and 13C shift tables that OpenDraw's NMR prediction uses. It is a database derived from the experimental spectra in nmrshiftdb2 (https://nmrshiftdb.nmr.uni-koeln.de) and is available under the nmrshiftdb2 Database License: https://nmrshiftdb.nmr.uni-koeln.de/nmrshiftdbhtml/nmrshiftdb2datalicense.txt . The OpenDraw code (including nmrcore.js and build.js) is MIT.

## How it is built

    node build.js nmrshiftdb2withsignals.sd nmrdb.js [--eval]

The input is the nmrshiftdb2 SD file with signals (sourceforge project nmrshiftdb2, files/data). Spectra marked as predicted or computed are skipped. For every heavy atom, nmrcore.js `codes()` makes environment codes for spheres 0-5 (HOSE-like). The table stores, per code hash (FNV-1a of "level:code"), the median shift (mean if fewer than 3 values) and the number of values. 1H shifts are stored per heavy atom carrying the H.

## Format

`window.ODNMRDB = {ver, date, c:{n, scale, enc:"vz", data}, h:{...}}`. `data` is base64 of deflate-raw of: n unsigned LEB128 varints (deltas of the sorted 32-bit key hashes), then n little-endian Int16 values (shift x scale; scale 10 for 13C, 100 for 1H), then n Uint8 counts (capped at 255). `loadTableAsync()` in nmrcore.js reads it.

## Accuracy (--eval: 10% of molecules held out by InChIKey)

13C: mean absolute error 2.46 ppm, median 0.90, 90% within 6.4 ppm (36,760 shifts).
1H: mean absolute error 0.27 ppm, median 0.09, 90% within 0.66 ppm (12,782 shifts).
