// UC06 and UC12. The API returns only the signed-in driver's bookings.
const filters = document.getElementById("filters");
const tableBody = document.querySelector("#reservations-table tbody");
const dateSort = document.getElementById("date-sort");
const emptyMessage = document.getElementById("empty-message");
let currentToast;
let filterChange = 0;
const cancelDialog = document.getElementById("cancel-dialog");
const token = localStorage.getItem("token");
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { timeStyle: "short" });

let bookings = [];
let selectedStatus = "All";
let pendingCancel = null;
let busy = null;
let loaded = false;

function formatSpotLabel(location) {
  if (typeof location !== "string" || !location.trim()) return "Unknown spot";
  const match = location.match(/ - Spot (\d+)$/);
  return match ? match[1] : location;
}

function statusOf(booking) {
  if (booking.reservationStatus === "Unpaid" && booking.payment?.paymentStatus === "Complete") {
    return "Awaiting confirmation";
  }
  if (booking.reservationStatus !== "Paid") return booking.reservationStatus;
  if (Date.now() < booking.start) return "Upcoming";
  return Date.now() < booking.end ? "In progress" : "Completed";
}

function canCancel(booking) {
  return booking._id && booking.start > Date.now() &&
    ["Paid", "Unpaid"].includes(booking.reservationStatus);
}

function showNotice(text = "", failed = false) {
  if (currentToast) hideToast(currentToast);
  currentToast = text ? showToast(text, failed ? "error" : "success") : null;
}

function action(cell, label, booking, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "filter-btn";
  button.textContent = busy === booking && label === booking.actionLabel
    ? (label === "Cancel" ? "Cancelling…" : "Confirming…") : label;
  button.disabled = Boolean(busy);
  button.setAttribute("aria-label", label + " reservation for " + booking.description);
  button.addEventListener("click", handler);
  cell.append(button);
}

function renderHistory() {
  if (!loaded) return;
  tableBody.replaceChildren();
  // Compare timestamps, including the time of day, rather than formatted date strings.
  const order = dateSort.value === "oldest" ? 1 : -1;
  bookings.sort((a, b) => order * (a.start - b.start));

  for (const booking of bookings) {
    const status = statusOf(booking);
    if (selectedStatus !== "All" && status !== selectedStatus) continue;

    const row = tableBody.insertRow();
    const spot = row.insertCell();
    spot.textContent = formatSpotLabel(booking.parkingSpotID?.spotLocation);
    spot.title = booking.parkingSpotID?.spotLocation || "";
    row.insertCell().textContent = booking.date;
    row.insertCell().textContent = booking.time;

    const amount = row.insertCell();
    const value = booking.payment?.paymentAmount;
    amount.textContent = typeof value === "number" ? "€" + value.toFixed(2) : "—";
    if (booking.payment?.paymentStatus === "Refunded") {
      const refunded = document.createElement("small");
      refunded.textContent = "Refunded";
      amount.append(refunded);
    }

    const cell = row.insertCell();
    const label = document.createElement("span");
    label.textContent = status;
    cell.append(label);
    if (status === "Awaiting confirmation" && booking._id && booking.end > Date.now()) {
      action(cell, "Confirm", booking, () => submitAction(booking, false));
    }
    if (canCancel(booking)) {
      action(cell, "Cancel", booking, () => askToCancel(booking));
    }
  }

  emptyMessage.hidden = tableBody.rows.length > 0;
  emptyMessage.textContent = bookings.length === 0
    ? "You have no reservations yet."
    : "No " + selectedStatus.toLowerCase() + " reservations.";
}

for (const button of filters.querySelectorAll("button")) {
  button.setAttribute("aria-pressed", String(button.classList.contains("active")));
  button.addEventListener("click", () => {
    for (const other of filters.querySelectorAll("button")) {
      other.classList.toggle("active", other === button);
      other.setAttribute("aria-pressed", String(other === button));
    }
    filterChange++;
    selectedStatus = button.textContent.trim();
    showNotice();
    renderHistory();
  });
}

dateSort.addEventListener("change", renderHistory);

function askToCancel(booking) {
  if (!canCancel(booking)) {
    renderHistory();
    showNotice("This reservation has already started.", true);
    return;
  }
  showNotice();
  pendingCancel = booking;
  document.getElementById("cancel-details").textContent = booking.description;
  const paid = booking.reservationStatus === "Paid" || booking.payment?.paymentStatus === "Complete";
  document.getElementById("cancel-effect").textContent = paid
    ? "Your full payment will be refunded. The booking will stay in your history."
    : "This unpaid booking will be removed. Nothing will be charged.";
  cancelDialog.returnValue = "";
  cancelDialog.showModal();
}

cancelDialog.addEventListener("close", () => {
  const booking = pendingCancel;
  pendingCancel = null;
  if (booking && cancelDialog.returnValue === "cancel-booking") {
    submitAction(booking, true);
  }
});

async function submitAction(booking, cancel) {
  if (busy) return;
  // The start time may have passed while the confirmation dialog was open.
  if (cancel && !canCancel(booking)) {
    renderHistory();
    showNotice("This reservation has already started.", true);
    return;
  }
  if (localStorage.getItem("token") !== token) {
    window.location.reload();
    return;
  }
  const filterAtClick = filterChange;
  busy = booking;
  booking.actionLabel = cancel ? "Cancel" : "Confirm";
  renderHistory();
  showNotice();
  tableBody.setAttribute("aria-busy", "true");
  const path = "/reservations/" + encodeURIComponent(booking._id);
  let result;
  try {
    if (cancel) {
      const response = await requestApi("DELETE", path, undefined, token);
      if (response.refund) {
        booking.reservationStatus = "Cancelled";
        booking.payment = { ...booking.payment, paymentStatus: "Refunded",
          paymentAmount: response.refund.amount };
        result = "Reservation cancelled. Refund recorded: €" + response.refund.amount.toFixed(2) + ".";
      } else {
        // UC12 removes unpaid holds. A deleted record must not reappear after reload.
        bookings = bookings.filter(item => item !== booking);
        result = "Unpaid reservation cancelled. Nothing was charged.";
      }
    } else {
      // Recovery after a successful payment and a lost confirmation. Never pay again.
      const response = await postToApi(path + "/confirm", {}, token);
      booking.reservationStatus = response.reservation.status;
      result = "Reservation confirmed. No additional payment was taken.";
    }
    if (filterChange === filterAtClick) showNotice(result);
  } catch (error) {
    if (filterChange === filterAtClick) showNotice(error.message + " Refresh to check the latest status.", true);
  } finally {
    busy = null;
    delete booking.actionLabel;
    renderHistory();
    tableBody.setAttribute("aria-busy", "false");
    if (document.activeElement === document.body) filters.querySelector(".active").focus();
  }
}

async function showMyHistory() {
  emptyMessage.hidden = false;
  emptyMessage.textContent = "Loading your reservation history…";
  try {
    if (!token) throw new Error("Please sign in.");
    const [reservations, payments] = await Promise.all([
      getFromApi("/reservations/mine", token),
      getFromApi("/payments/mine", token)
    ]);
    const list = Array.isArray(reservations) ? reservations : reservations.reservations;
    const paymentList = Array.isArray(payments) ? payments : payments.payments;
    const byId = new Map(paymentList.map(payment => [payment._id, payment]));
    bookings = list.map(booking => {
      const ref = booking.paymentID;
      const payment = byId.get(ref?._id ?? ref) || ref;
      const start = new Date(booking.reservationStartTime);
      const end = new Date(booking.reservationEndTime);
      const date = dateFormat.formatRange(start, end);
      const time = timeFormat.format(start) + " - " + timeFormat.format(end);
      const description = (booking.parkingSpotID?.spotLocation || "Unknown spot") + ", " + date + ", " + time;
      return { ...booking, payment, start, end, date, time, description };
    });
    loaded = true;
    renderHistory();
  } catch (error) {
    emptyMessage.textContent = "Couldn’t load your reservation history. Please try again later.";
  }
}

showMyHistory();
// Returning with Back may restore the old page after another booking or cancellation.
window.addEventListener("pageshow", event => {
  if (event.persisted) window.location.reload();
});
