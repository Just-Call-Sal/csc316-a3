/* ============================================================
   chart.js  —  All D3 rendering:
     - Focus chart (gap areas, lines, axes, grid)
     - Context / brush chart
     - Tooltip + crosshair
     - Toggle animation
   ============================================================ */

document.addEventListener("appDataReady", function () {
  "use strict";

  const {
    data, margin, marginCtx,
    focusHeight, contextHeight,
    xFull, xFocus, yFocus, yContext,
  } = window.App;

  // ── Format helpers ────────────────────────────────────────
  const fmtDate  = d3.timeFormat("%b %d, %Y");
  const fmtTemp  = v => (v > 0 ? "+" : "") + v.toFixed(1) + "°C";
  const bisect   = d3.bisector(d => d.date).left;

  // ── Dimensions derived from SVG widths ───────────────────
  const focusSvg   = d3.select("#focus-chart");
  const contextSvg = d3.select("#context-chart");

  // Compute pixel widths from parent containers
  const totalFocusW  = document.getElementById("focus-container").clientWidth  || 900;
  const totalCtxW    = document.getElementById("context-container").clientWidth || 900;

  const innerFocusW  = totalFocusW  - margin.left    - margin.right;
  const innerFocusH  = focusHeight;
  const innerCtxW    = totalCtxW    - marginCtx.left - marginCtx.right;
  const innerCtxH    = contextHeight;

  // Set explicit SVG sizes
  focusSvg
    .attr("viewBox", `0 0 ${totalFocusW} ${innerFocusH + margin.top + margin.bottom}`)
    .attr("height", innerFocusH + margin.top + margin.bottom);

  contextSvg
    .attr("viewBox", `0 0 ${totalCtxW} ${innerCtxH + marginCtx.top + marginCtx.bottom}`)
    .attr("height", innerCtxH + marginCtx.top + marginCtx.bottom);

  // Update scale ranges to pixel widths
  xFull.range([0, innerFocusW]);
  xFocus.range([0, innerFocusW]);
  yFocus.range([innerFocusH, 0]);
  yContext.range([innerCtxH, 0]);

  const xCtx = d3.scaleTime()
    .domain(xFull.domain())
    .range([0, innerCtxW]);

  // ── Focus chart group ────────────────────────────────────
  const gFocus = focusSvg.append("g")
    .attr("class", "focus-group")
    .attr("transform", `translate(${margin.left},${margin.top})`);

  // Clip-path so paths don't overflow when brushing
  focusSvg.append("defs").append("clipPath")
    .attr("id", "focus-clip")
    .append("rect")
    .attr("width", innerFocusW)
    .attr("height", innerFocusH);

  // ── Grid lines ───────────────────────────────────────────
  const gridG = gFocus.append("g").attr("class", "grid");
  function drawGrid() {
    gridG.call(
      d3.axisLeft(yFocus).tickSize(-innerFocusW).tickFormat("")
        .ticks(8)
    );
    gridG.selectAll("line").attr("stroke", "rgba(255,255,255,0.05)");
    gridG.select(".domain").remove();
  }
  drawGrid();

  // ── Axes ─────────────────────────────────────────────────
  const xAxisGroup = gFocus.append("g")
    .attr("class", "axis axis--x")
    .attr("transform", `translate(0,${innerFocusH})`);

  const yAxisGroup = gFocus.append("g")
    .attr("class", "axis axis--y");

  // Y-axis label
  gFocus.append("text")
    .attr("class", "axis-label")
    .attr("transform", "rotate(-90)")
    .attr("x", -innerFocusH / 2)
    .attr("y", -margin.left + 14)
    .attr("text-anchor", "middle")
    .attr("fill", "var(--text-muted)")
    .attr("font-size", "11px")
    .attr("font-family", "var(--font)")
    .text("Temperature (°C)");

  function buildXAxis(scale) {
    const [start, end] = scale.domain();
    const spanDays = (end - start) / (1000 * 60 * 60 * 24);

    if (spanDays > 1200) {
      return d3.axisBottom(scale)
        .ticks(d3.timeYear.every(1))
        .tickFormat(d3.timeFormat("%Y"))
        .tickSizeOuter(0);
    }
    if (spanDays > 365) {
      return d3.axisBottom(scale)
        .ticks(d3.timeMonth.every(3))
        .tickFormat(d3.timeFormat("%b '%y"))
        .tickSizeOuter(0);
    }
    if (spanDays > 120) {
      return d3.axisBottom(scale)
        .ticks(d3.timeMonth.every(1))
        .tickFormat(d3.timeFormat("%b %Y"))
        .tickSizeOuter(0);
    }
    if (spanDays > 45) {
      return d3.axisBottom(scale)
        .ticks(d3.timeWeek.every(2))
        .tickFormat(d3.timeFormat("%b %d"))
        .tickSizeOuter(0);
    }
    if (spanDays > 14) {
      return d3.axisBottom(scale)
        .ticks(d3.timeWeek.every(1))
        .tickFormat(d3.timeFormat("%b %d"))
        .tickSizeOuter(0);
    }
    return d3.axisBottom(scale)
      .ticks(d3.timeDay.every(2))
      .tickFormat(d3.timeFormat("%b %d"))
      .tickSizeOuter(0);
  }

  function drawAxes() {
    xAxisGroup.call(buildXAxis(xFocus));
    yAxisGroup.call(
      d3.axisLeft(yFocus)
        .ticks(8)
        .tickFormat(d => d + "°")
        .tickSizeOuter(0)
    );
  }
  drawAxes();

  // ── 0°C reference line ───────────────────────────────────
  const zeroLine = gFocus.append("line")
    .attr("class", "zero-line")
    .attr("x1", 0).attr("x2", innerFocusW)
    .attr("y1", yFocus(0)).attr("y2", yFocus(0))
    .attr("stroke", "rgba(255,255,255,0.18)")
    .attr("stroke-dasharray", "4 3")
    .attr("stroke-width", 1);

  // ── Area & line path groups (clipped) ───────────────────
  const gPaths = gFocus.append("g").attr("clip-path", "url(#focus-clip)");

  // ── Area generators ──────────────────────────────────────
  // Cold gap: avg_temperature above, feelsLike (windchill) below
  const areaColdGen = d3.area()
    .defined(d => d.gapType === "cold")
    .x( d => xFocus(d.date))
    .y0(d => yFocus(d.avg))
    .y1(d => yFocus(d.feelsLike))
    .curve(d3.curveMonotoneX);

  // Hot gap: avg_temperature below, feelsLike (humidex) above
  const areaHotGen = d3.area()
    .defined(d => d.gapType === "hot")
    .x( d => xFocus(d.date))
    .y0(d => yFocus(d.avg))
    .y1(d => yFocus(d.feelsLike))
    .curve(d3.curveMonotoneX);

  // Collapsed versions (area collapses to avg_temperature line)
  const areaColdCollapsed = d3.area()
    .defined(d => d.gapType === "cold")
    .x( d => xFocus(d.date))
    .y0(d => yFocus(d.avg))
    .y1(d => yFocus(d.avg))
    .curve(d3.curveMonotoneX);

  const areaHotCollapsed = d3.area()
    .defined(d => d.gapType === "hot")
    .x( d => xFocus(d.date))
    .y0(d => yFocus(d.avg))
    .y1(d => yFocus(d.avg))
    .curve(d3.curveMonotoneX);

  // ── Line generators ──────────────────────────────────────
  const lineActualGen = d3.line()
    .defined(d => d.avg !== null)
    .x(d => xFocus(d.date))
    .y(d => yFocus(d.avg))
    .curve(d3.curveMonotoneX);

  const lineFeelsColdGen = d3.line()
    .defined(d => d.gapType === "cold")
    .x(d => xFocus(d.date))
    .y(d => yFocus(d.feelsLike))
    .curve(d3.curveMonotoneX);

  const lineFeelsHotGen = d3.line()
    .defined(d => d.gapType === "hot")
    .x(d => xFocus(d.date))
    .y(d => yFocus(d.feelsLike))
    .curve(d3.curveMonotoneX);

  // ── Draw paths ────────────────────────────────────────────
  const pathCold = gPaths.append("path")
    .datum(data)
    .attr("class", "area-cold")
    .attr("d", areaColdGen);

  const pathHot = gPaths.append("path")
    .datum(data)
    .attr("class", "area-hot")
    .attr("d", areaHotGen);

  // Actual temperature line (drawn on top of areas)
  const pathActual = gPaths.append("path")
    .datum(data)
    .attr("class", "line-actual")
    .attr("d", lineActualGen);

  const pathFeelsCold = gPaths.append("path")
    .datum(data)
    .attr("class", "line-feels cold")
    .attr("d", lineFeelsColdGen);

  const pathFeelsHot = gPaths.append("path")
    .datum(data)
    .attr("class", "line-feels hot")
    .attr("d", lineFeelsHotGen);

  // ── Toggle button ─────────────────────────────────────────
  let gapVisible = true;
  const toggleBtn = document.getElementById("toggle-btn");

  toggleBtn.addEventListener("click", function () {
    gapVisible = !gapVisible;

    if (gapVisible) {
      toggleBtn.textContent = "";
      toggleBtn.innerHTML   = '<span class="btn-icon">◉</span> Hide Feels-Like Gap';
      toggleBtn.classList.remove("active");

      pathCold.transition().duration(600).ease(d3.easeCubicInOut)
        .attr("d", areaColdGen(data));
      pathHot.transition().duration(600).ease(d3.easeCubicInOut)
        .attr("d", areaHotGen(data));
      pathFeelsCold.transition().duration(400).style("opacity", 0.75);
      pathFeelsHot.transition().duration(400).style("opacity", 0.75);
    } else {
      toggleBtn.textContent = "";
      toggleBtn.innerHTML   = '<span class="btn-icon">○</span> Show Feels-Like Gap';
      toggleBtn.classList.add("active");

      pathCold.transition().duration(600).ease(d3.easeCubicInOut)
        .attr("d", areaColdCollapsed(data));
      pathHot.transition().duration(600).ease(d3.easeCubicInOut)
        .attr("d", areaHotCollapsed(data));
      pathFeelsCold.transition().duration(300).style("opacity", 0);
      pathFeelsHot.transition().duration(300).style("opacity", 0);
    }

    document.dispatchEvent(new CustomEvent("gapVisibilityChanged", {
      detail: { visible: gapVisible }
    }));
  });

  // ── Tooltip & Crosshair ───────────────────────────────────
  const tooltip    = document.getElementById("tooltip");
  const ttDate     = tooltip.querySelector(".tt-date");
  const ttActual   = tooltip.querySelector(".tt-actual");
  const ttFeels    = tooltip.querySelector(".tt-feels");
  const ttGap      = tooltip.querySelector(".tt-gap");
  const ttGapRow   = tooltip.querySelector(".tt-gap-row");

  // Crosshair overlay group (always on top)
  const gCross = gFocus.append("g").attr("class", "crosshair-group");

  const crossLine = gCross.append("line")
    .attr("class", "crosshair")
    .attr("y1", 0).attr("y2", innerFocusH)
    .style("opacity", 0);

  const crossDot = gCross.append("circle")
    .attr("class", "crosshair-dot")
    .attr("r", 4)
    .style("opacity", 0);

  // Invisible overlay rect for mouse capture
  const overlayRect = gFocus.append("rect")
    .attr("class", "overlay")
    .attr("width", innerFocusW)
    .attr("height", innerFocusH)
    .attr("fill", "none")
    .style("pointer-events", "all")
    .on("mousemove", handleMouseMove)
    .on("mouseleave", handleMouseLeave);

  function handleMouseMove(event) {
    const [mx] = d3.pointer(event);
    const hovDate = xFocus.invert(mx);
    const idx     = bisect(data, hovDate, 1);
    const d0      = data[idx - 1];
    const d1      = data[idx];
    if (!d0 && !d1) return;
    const d = !d1 ? d0 : !d0 ? d1 :
      (hovDate - d0.date < d1.date - hovDate ? d0 : d1);

    const x = xFocus(d.date);
    const y = yFocus(d.avg);

    // Move crosshair
    crossLine.attr("x1", x).attr("x2", x).style("opacity", 1);
    crossDot
      .attr("cx", x).attr("cy", y)
      .attr("class", `crosshair-dot ${d.gapType}`)
      .style("opacity", 1);

    // Fill tooltip
    ttDate.textContent      = fmtDate(d.date);
    ttActual.textContent    = fmtTemp(d.avg);
    ttFeels.textContent     = d.gapType !== "none" ? fmtTemp(d.feelsLike) : "—";

    if (d.gapType !== "none") {
      const sign = d.gapType === "cold" ? "" : "+";
      ttGap.textContent  = sign + fmtTemp(d.feelsLike - d.avg);
      ttGap.className    = `tt-gap tt-value ${d.gapType}`;
      ttGapRow.style.display = "";
    } else {
      ttGapRow.style.display = "none";
    }

    // Position tooltip (fixed, relative to viewport)
    const rect = focusSvg.node().getBoundingClientRect();
    let tx = rect.left + margin.left + x + 14;
    let ty = event.clientY;
    // Flip left if near right edge
    if (tx + 180 > window.innerWidth) tx = rect.left + margin.left + x - 180;
    tooltip.style.left   = tx + "px";
    tooltip.style.top    = ty + "px";
    tooltip.classList.add("visible");
    tooltip.setAttribute("aria-hidden", "false");
  }

  function handleMouseLeave() {
    crossLine.style("opacity", 0);
    crossDot.style("opacity", 0);
    tooltip.classList.remove("visible");
    tooltip.setAttribute("aria-hidden", "true");
  }

  // ── Context / Brush chart ─────────────────────────────────
  const gCtx = contextSvg.append("g")
    .attr("class", "context-group")
    .attr("transform", `translate(${marginCtx.left},${marginCtx.top})`);

  // Context area paths (cold + hot, fixed scale)
  const ctxAreaColdGen = d3.area()
    .defined(d => d.gapType === "cold")
    .x( d => xCtx(d.date))
    .y0(d => yContext(d.avg))
    .y1(d => yContext(d.feelsLike))
    .curve(d3.curveMonotoneX);

  const ctxAreaHotGen = d3.area()
    .defined(d => d.gapType === "hot")
    .x( d => xCtx(d.date))
    .y0(d => yContext(d.avg))
    .y1(d => yContext(d.feelsLike))
    .curve(d3.curveMonotoneX);

  const ctxLineGen = d3.line()
    .defined(d => d.avg !== null)
    .x(d => xCtx(d.date))
    .y(d => yContext(d.avg))
    .curve(d3.curveMonotoneX);

  gCtx.append("path").datum(data).attr("class", "area-cold").attr("d", ctxAreaColdGen);
  gCtx.append("path").datum(data).attr("class", "area-hot").attr("d", ctxAreaHotGen);
  gCtx.append("path").datum(data).attr("class", "line-actual").attr("stroke-width", "1").attr("d", ctxLineGen);

  // Context x-axis
  gCtx.append("g")
    .attr("class", "axis axis--x")
    .attr("transform", `translate(0,${innerCtxH})`)
    .call(
      d3.axisBottom(xCtx)
        .ticks(d3.timeYear.every(1))
        .tickFormat(d3.timeFormat("%Y"))
        .tickSizeOuter(0)
    );

  // ── Brush ────────────────────────────────────────────────
  const brush = d3.brushX()
    .extent([[0, 0], [innerCtxW, innerCtxH]])
    .on("brush end", brushed);

  const brushG = gCtx.append("g")
    .attr("class", "brush")
    .call(brush)
    .call(brush.move, xCtx.range()); // select full range initially

  // Double-click on context chart resets to full view
  contextSvg.on("dblclick", function () {
    brushG.call(brush.move, xCtx.range());
  });

  function brushed(event) {
    if (!event.selection) return;
    const [x0, x1] = event.selection;
    xFocus.domain([xCtx.invert(x0), xCtx.invert(x1)]);
    updateFocus();
  }

  // ── updateFocus: redraws focus chart on brush change ─────
  function updateFocus() {
    const t = d3.transition().duration(250).ease(d3.easeCubicOut);

    // Redraw areas
    pathCold.transition(t).attr("d", gapVisible ? areaColdGen(data) : areaColdCollapsed(data));
    pathHot.transition(t).attr("d",  gapVisible ? areaHotGen(data)  : areaHotCollapsed(data));
    pathActual.transition(t).attr("d", lineActualGen(data));
    pathFeelsCold.transition(t).attr("d", lineFeelsColdGen(data));
    pathFeelsHot.transition(t).attr("d", lineFeelsHotGen(data));

    // Redraw x-axis
    xAxisGroup.transition(t).call(buildXAxis(xFocus));

    // Redraw 0°C line (y doesn't change, only need it if y domain changed)
    zeroLine.attr("y1", yFocus(0)).attr("y2", yFocus(0));

    // Notify annotations module
    document.dispatchEvent(new CustomEvent("focusUpdated"));
  }

  // Export updateFocus so annotations.js can call it if needed
  window.App.updateFocus = updateFocus;
  window.App.xFocusRange = () => xFocus.domain();
  window.App.gFocus      = gFocus;
  window.App.innerFocusH = innerFocusH;
  window.App.innerFocusW = innerFocusW;
  window.App.margin      = margin;
  window.App.isGapVisible = function () {
    return gapVisible;
  };
  window.App.raiseOverlay = function () {
    overlayRect.raise();
  };

  // Signal that chart is rendered
  document.dispatchEvent(new CustomEvent("chartReady"));
});
