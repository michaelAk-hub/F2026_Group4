// Violations review page for the administrator - Stefania (Week 7, tests added in Week 8)
// Shows the open violations and lets the admin resolve or dismiss them with a note (RQ19).
// It uses the violations API of Neofytos: GET /api/violations and PUT /api/violations/:id.
// Other files it uses: api.js (requestApi, Maria) and toast.js (showToast).

var selectedViolation = null; // the violation the admin is reviewing
var saving = false;           // true while a review is being sent

// "2026-11-27T19:05:00.000Z" -> "27/11/2026 21:05" (local time)
function formatViolationDate(text) {
  var date = new Date(text);
  if (!text || isNaN(date.getTime())) {
    return "Unknown date";
  }
  var day = String(date.getDate()).padStart(2, "0");
  var month = String(date.getMonth() + 1).padStart(2, "0");
  var hours = String(date.getHours()).padStart(2, "0");
  var minutes = String(date.getMinutes()).padStart(2, "0");
  return day + "/" + month + "/" + date.getFullYear() + " " + hours + ":" + minutes;
}

// one row of the table: spot, type, date and a Review button
function addViolationRow(violation) {
  var row = document.getElementById("violations-list").insertRow();
  row.dataset.id = violation.id;

  row.insertCell().textContent = violation.spotLocation || "Unknown spot";
  row.insertCell().textContent = violation.type || "Unknown violation";
  row.insertCell().textContent = formatViolationDate(violation.date);

  var button = document.createElement("button");
  button.type = "button";
  button.className = "filter-btn";
  button.textContent = "Review";
  button.addEventListener("click", function () {
    openReview(violation);
  });
  row.insertCell().appendChild(button);
}

// when the table is empty, show the message instead
function showEmptyMessage() {
  var rows = document.querySelectorAll("#violations-list tr").length;
  document.getElementById("violations-table").hidden = rows === 0;
  document.getElementById("violations-status").textContent = rows === 0 ? "There are no open violations." : "";
}

// GET /api/violations gives only the open (Unresolved) violations
async function loadViolations() {
  var status = document.getElementById("violations-status");
  document.getElementById("violations-table").hidden = true;
  document.getElementById("retry-violations").hidden = true;
  document.getElementById("violations-list").innerHTML = "";
  status.textContent = "Loading violations...";

  try {
    var result = await requestApi("GET", "/violations", undefined, localStorage.getItem("token"));
    for (var i = 0; i < result.violations.length; i++) {
      addViolationRow(result.violations[i]);
    }
    showEmptyMessage();
    return true;
  } catch (error) {
    status.textContent = "Could not load violations. " + error.message;
    document.getElementById("retry-violations").hidden = false;
    return false;
  }
}

// show the review box for one violation
function openReview(violation) {
  if (saving) {
    return;
  }
  selectedViolation = violation;
  document.getElementById("review-details").textContent =
    (violation.spotLocation || "Unknown spot") + " - " + (violation.type || "Unknown violation") +
    " - " + formatViolationDate(violation.date);
  document.getElementById("violation-note").value = "";
  document.getElementById("violation-review-error").textContent = "";
  document.getElementById("violation-review").hidden = false;
  document.getElementById("violation-note").focus();
}

function closeReview() {
  selectedViolation = null;
  document.getElementById("violation-review").hidden = true;
  document.getElementById("violation-note").value = "";
  document.getElementById("violation-review-error").textContent = "";
}

// the 3 buttons of the review box are off while saving
function setReviewButtons(disabled) {
  document.getElementById("resolve-violation").disabled = disabled;
  document.getElementById("dismiss-violation").disabled = disabled;
  document.getElementById("cancel-review").disabled = disabled;
}

// status is "Resolved" or "Dismissed". Gives back true when it was saved.
async function saveReview(status) {
  if (saving || selectedViolation === null) {
    return false;
  }

  var note = document.getElementById("violation-note").value.trim();
  var error = document.getElementById("violation-review-error");
  if (note === "") {
    error.textContent = "Enter a review note.";
    document.getElementById("violation-note").focus();
    return false;
  }

  saving = true;
  setReviewButtons(true);
  error.textContent = "";

  try {
    var id = selectedViolation.id;
    var result = await requestApi("PUT", "/violations/" + encodeURIComponent(id),
      { status: status, note: note }, localStorage.getItem("token"));

    // the violation is closed now, so its row leaves the list of open violations
    var row = document.querySelector('#violations-list tr[data-id="' + id + '"]');
    if (row) {
      row.remove();
    }
    showEmptyMessage();
    closeReview();
    showToast(result.message, "success"); // "Violation resolved." or "Violation dismissed."
    return true;
  } catch (err) {
    // for example "This violation is already closed."
    error.textContent = "Could not save the review. " + err.message;
    return false;
  } finally {
    saving = false;
    setReviewButtons(false);
  }
}

// admin-violations.html calls this once when the page opens
function setupViolations() {
  document.getElementById("violation-review-form").addEventListener("submit", function (event) {
    event.preventDefault(); // Enter in the note does not reload the page
  });
  document.getElementById("resolve-violation").addEventListener("click", function () {
    saveReview("Resolved");
  });
  document.getElementById("dismiss-violation").addEventListener("click", function () {
    saveReview("Dismissed");
  });
  document.getElementById("cancel-review").addEventListener("click", closeReview);
  document.getElementById("retry-violations").addEventListener("click", loadViolations);
  loadViolations();
}

// lets the Jest tests use the functions (the browser ignores this)
if (typeof module !== "undefined") {
  module.exports = { formatViolationDate, addViolationRow, showEmptyMessage, loadViolations, openReview, closeReview, saveReview, setupViolations };
}
