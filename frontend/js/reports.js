// Week 7: Admin reports (RQ20).
(() => {
  // Use the same admin access check as the other admin pages.
  if (whereToGo("admin") !== null) {
    requireRole("admin");
    return;
  }

  const range = document.getElementById("report-range");
  const status = document.getElementById("report-status");
  const retry = document.getElementById("retry-report");
  const results = document.getElementById("report-results");
  const chartPanel = document.getElementById("report-charts");
  const reportValues = document.getElementById("report-values");
  const rows = document.getElementById("report-rows");

  const euros = new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR"
  });

  let requestNumber = 0;
  let charts = [];

  // Draft API format. Each bucket holds the values for one point on the charts.
    // Read the three values shown in the charts from each API period.
  function reportBuckets(response) {
    const periods = response?.periods;

    if (!Array.isArray(periods)) {
      throw new Error("The server returned an unexpected report format.");
    }

    return periods.map(period => {
      const label = period?.label;
      const usage = period?.usage?.reservations;
      const revenue = period?.revenue?.amount;
      const violations = period?.violations?.total;

      if (typeof label !== "string" || ![usage, revenue, violations].every(Number.isFinite)) {
        throw new Error("The server returned an unexpected report format.");
      }

      return { label, usage, revenue, violations };
    });
  }

  function showValues(buckets) {
    for (const bucket of buckets) {
      const row = rows.insertRow();
      const values = [
        bucket.label,
        bucket.usage,
        euros.format(bucket.revenue),
        bucket.violations
      ];

      for (const value of values) {
        row.insertCell().textContent = value;
      }
    }
  }

  function addChart(canvasId, values, labels, color, countAxis = false) {
    const chart = new Chart(document.getElementById(canvasId), {
      type: "bar",
      data: {
        labels,
        datasets: [{ data: values, backgroundColor: color }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: {
            beginAtZero: true,
            // Reservation and violation counts are whole numbers.
            ticks: countAxis ? { precision: 0 } : {}
          }
        }
      }
    });

    charts.push(chart);
  }

  function clearCharts() {
    charts.forEach(chart => chart.destroy());
    charts = [];
    chartPanel.hidden = true;
  }

  function showCharts(buckets) {
    // The values table is still usable if Chart.js cannot load.
    if (typeof Chart !== "function") return false;

    const labels = buckets.map(bucket => bucket.label);
    chartPanel.hidden = false;

    try {
      addChart("usage-chart", buckets.map(bucket => bucket.usage), labels, "#1558d6", true);
      addChart("revenue-chart", buckets.map(bucket => bucket.revenue), labels, "#2e7d32");
      addChart("violations-chart", buckets.map(bucket => bucket.violations), labels, "#c62828", true);
      return true;
    } catch {
      clearCharts();
      return false;
    }
  }

  async function loadReport() {
    const currentRequest = ++requestNumber;
    const selectedRange = range.value;

    clearCharts();
    rows.replaceChildren();
    results.hidden = true;
    retry.hidden = true;
    status.textContent = "Loading report…";

    try {
      const token = localStorage.getItem("token");
      const response = await getFromApi(
        "/reports?range=" + encodeURIComponent(selectedRange),
        token
      );

      // Ignore an older reply if the administrator has changed the period again.
      if (currentRequest !== requestNumber) return;

      const buckets = reportBuckets(response);
      // The API includes periods even when all chart values are zero.
      if (buckets.every(bucket =>
        bucket.usage === 0 && bucket.revenue === 0 && bucket.violations === 0
      )) {
            status.textContent = "No data is available for this report period.";
        return;
      }

      showValues(buckets);
      results.hidden = false;
      const chartsAvailable = showCharts(buckets);
      if (!chartsAvailable) reportValues.open = true;

      status.textContent = chartsAvailable
        ? ""
        : "Charts could not load. The report values are shown below.";
    } catch (error) {
      if (currentRequest !== requestNumber) return;
      status.textContent = "Could not load the report. " + error.message;
      retry.hidden = false;
    }
  }

  range.addEventListener("change", loadReport);
  retry.addEventListener("click", loadReport);
  loadReport();
})();