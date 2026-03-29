/* ============================================================
   annotations.js  —  d3-annotation callouts for key events
   Waits for "chartReady" then renders annotations.
   Re-renders on "focusUpdated" (brush changes).
   ============================================================ */

document.addEventListener("chartReady", function () {
  "use strict";

  const { data, xFocus, yFocus, gFocus, innerFocusH, innerFocusW } = window.App;
  const fmtDate = d3.timeFormat("%b %d, %Y");

  // ── Annotation data definitions ───────────────────────────
  // Each entry: { date string, note title, note label, dx, dy }
  const ANNOTATIONS_DEF = [
    {
      dateStr : "2026-01-23",
      title   : "Rexdale Cold Snap",
      label   : "Windchill −28°C · Jan 23, 2026",
      dx      :  70,
      dy      : -55,
      color   : "var(--cold)",
    }
  ];

  // Resolve each definition to the actual datum
  const parseDate = d3.timeParse("%Y-%m-%d");
  const resolved  = ANNOTATIONS_DEF.map(function (def) {
    const target = parseDate(def.dateStr);
    const datum  = data.find(d => d.date.getTime() === target.getTime());
    return { def, datum };
  }).filter(r => r.datum);    // skip any that didn't find a match

  // Data-driven summer peak: pick the highest humidex day in the dataset.
  const summerPeakDatum = data.reduce(function (best, d) {
    if (d.humidex === null) return best;
    if (!best) return d;
    return d.humidex > best.humidex ? d : best;
  }, null);

  if (summerPeakDatum) {
    resolved.push({
      def: {
        title : "Summer Humidex Peak",
        label : `Humidex ${summerPeakDatum.humidex.toFixed(0)}°C · ${fmtDate(summerPeakDatum.date)}`,
        dx    : -75,
        dy    : -45,
        color : "var(--hot)",
      },
      datum: summerPeakDatum,
    });
  }

  // ── Annotation group placeholder ─────────────────────────
  // Remove any existing group before (re)drawing
  gFocus.select(".annotation-group").remove();

  const annotationGroup = gFocus.append("g")
    .attr("class", "annotation-group");

  // ── Draw / update function ────────────────────────────────
  function drawAnnotations() {
    annotationGroup.selectAll("*").remove();

    if (window.App && typeof window.App.isGapVisible === "function" && !window.App.isGapVisible()) {
      return;
    }

    const [domStart, domEnd] = xFocus.domain();

    // Build annotation objects for items currently in view
    const visibleAnnotations = resolved
      .filter(r => r.datum.date >= domStart && r.datum.date <= domEnd)
      .map(function ({ def, datum }) {
        const x = xFocus(datum.date);
        const y = yFocus(datum.feelsLike);

        // Keep callouts inside chart bounds when events are near edges.
        const noteWidth = 170;
        const notePad = 20;
        const dx = (x > innerFocusW - (noteWidth + notePad))
          ? -Math.abs(def.dx)
          : Math.abs(def.dx);

        // Nudge vertically if callout would get too close to top/bottom.
        let dy = def.dy;
        if (y < 50) dy = Math.max(dy, 42);
        if (y > innerFocusH - 50) dy = Math.min(dy, -42);

        return {
          type      : window.d3.annotationCallout,
          className : def.color === "var(--cold)" ? "ann-cold" : "ann-hot",
          x,
          y,
          dx,
          dy,
          note      : {
            title  : def.title,
            label  : def.label,
            wrap   : 170,
            padding: 6,
            bgPadding: { top: 4, right: 7, bottom: 5, left: 7 },
          },
          subject: { radius: 5 },
          color  : def.color,
        };
      });

    if (!visibleAnnotations.length) return;

    // Use the global window.d3 namespace for d3-annotation
    const makeAnnotations = window.d3.annotation()
      .type(window.d3.annotationCallout)
      .annotations(visibleAnnotations);

    annotationGroup.call(makeAnnotations);

    // Style overrides — colour connector + subject per annotation
    annotationGroup.selectAll(".annotation").each(function (d) {
      const sel   = d3.select(this);
      const color = d.color || "var(--actual)";
      sel.select(".annotation-connector path").attr("stroke", color).attr("stroke-width", 1.5);
      sel.select(".annotation-subject circle").attr("stroke", color).attr("fill", "none");
      sel.select(".annotation-note-title").attr("fill", color);
      sel.select(".annotation-note-label").attr("fill", "var(--text-muted)");
      // Note background
      sel.select(".annotation-note-bg")
        .attr("fill", "rgba(10,14,24,0.72)")
        .attr("stroke", "rgba(190,205,235,0.32)")
        .attr("stroke-width", 1)
        .attr("rx", 5)
        .attr("ry", 5);
    });

    if (window.App && typeof window.App.raiseOverlay === "function") {
      window.App.raiseOverlay();
    }
  }

  // ── Initial draw ──────────────────────────────────────────
  drawAnnotations();

  // ── Re-draw whenever the brush updates the focus window ──
  document.addEventListener("focusUpdated", drawAnnotations);
  document.addEventListener("gapVisibilityChanged", drawAnnotations);
});
