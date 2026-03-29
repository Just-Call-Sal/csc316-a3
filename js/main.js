/* ============================================================
   main.js  —  Data loading, row conversion, shared scales
   Exports everything via window.App = { data, scales, … }
   ============================================================ */

(function () {
  "use strict";

  // ── Shared namespace ──────────────────────────────────────
  window.App = window.App || {};

  // ── Date parser ───────────────────────────────────────────
  const parseDate = d3.timeParse("%Y-%m-%d");

  // ── Row converter ─────────────────────────────────────────
  // Handles every edge-case in the Toronto CSV:
  //   • empty string for max_humidex / min_windchill → null
  //   • computes feelsLike & gapType per row
  function rowConverter(d) {
    const date = parseDate(d.date);
    if (!date) return null;                         // skip malformed dates

    const avg  = +d.avg_temperature;
    if (isNaN(avg)) return null;                    // skip rows without temp

    // Humidex & windchill: present only seasonally
    const humidex   = d.max_humidex   !== "" ? +d.max_humidex   : null;
    const windchill = d.min_windchill  !== "" ? +d.min_windchill : null;

    // Perception-gap logic:
    //   Winter → use windchill (feels colder) as lower bound
    //   Summer → use humidex   (feels hotter) as upper bound
    //   Otherwise → no gap, feelsLike == avg_temperature
    let feelsLike, gapType;

    if (windchill !== null && windchill < avg) {
      feelsLike = windchill;
      gapType   = "cold";
    } else if (humidex !== null && humidex > avg) {
      feelsLike = humidex;
      gapType   = "hot";
    } else {
      feelsLike = avg;
      gapType   = "none";
    }

    // Magnitude of perceived gap (always positive)
    const gapMag = Math.abs(feelsLike - avg);

    return { date, avg, feelsLike, gapType, gapMag, humidex, windchill };
  }

  // ── Load data ─────────────────────────────────────────────
  d3.csv("data/climate_data.csv", rowConverter).then(function (raw) {

    // Remove any rows that the converter returned null for
    const data = raw.filter(Boolean);
    data.sort((a, b) => a.date - b.date);           // ensure chronological order

    // ── Debug: log first 5 rows to console ──────────────────
    console.group("Perception Gap — first 5 rows");
    data.slice(0, 5).forEach(function (d) {
      console.log(
        d3.timeFormat("%Y-%m-%d")(d.date),
        "| avg:", d.avg.toFixed(1),
        "| feelsLike:", d.feelsLike.toFixed(1),
        "| gapType:", d.gapType,
        "| gap:", d.gapMag.toFixed(1)
      );
    });
    console.groupEnd();

    // ── Chart dimensions ────────────────────────────────────
    const margin       = { top: 30, right: 30, bottom: 32, left: 50 };
    const marginCtx    = { top: 10, right: 30, bottom: 24, left: 50 };
    const focusHeight  = 420;   // inner height (px)
    const contextHeight = 70;   // inner height of brush chart

    // Full date extent
    const [minDate, maxDate] = d3.extent(data, d => d.date);

    // Temperature extent (cover both avg and feelsLike)
    const allTemps  = data.flatMap(d => [d.avg, d.feelsLike]);
    const [minTemp, maxTemp] = d3.extent(allTemps);

    // ── Scales ──────────────────────────────────────────────
    // xFull is the baseline time scale for the full dataset width.
    // xFocus starts as a copy; brush events update its domain.
    const xFull  = d3.scaleTime().domain([minDate, maxDate]);
    const xFocus = d3.scaleTime().domain([minDate, maxDate]);

    const yFocus = d3.scaleLinear()
      .domain([minTemp - 3, maxTemp + 3])
      .nice();

    const yContext = d3.scaleLinear()
      .domain([minTemp - 3, maxTemp + 3])
      .nice();

    // ── Export to App namespace ──────────────────────────────
    window.App = {
      data,
      margin,
      marginCtx,
      focusHeight,
      contextHeight,
      xFull,
      xFocus,
      yFocus,
      yContext,
    };

    // ── Initialise chart module ──────────────────────────────
    // chart.js and annotations.js are loaded after main.js and
    // listen for the "appDataReady" custom event.
    document.dispatchEvent(new CustomEvent("appDataReady"));

  }).catch(function (err) {
    console.error("Failed to load climate_data.csv:", err);
    document.getElementById("focus-container").innerHTML =
      '<p style="padding:2rem;color:#ff6432;">' +
      '⚠ Could not load data. Serve this project via a local HTTP server ' +
      '(e.g. <code>npx serve .</code> or VS Code Live Server).</p>';
  });

}());
