/** @jest-environment jsdom */

const fs = require("node:fs");
const path = require("node:path");

const dashboard = fs.readFileSync(path.join(__dirname, "../dashboard.html"), "utf8");
const token = "test-driver-token";
const now = Date.parse("2026-12-12T12:00:00Z");
const hour = 60 * 60 * 1000;

function booking(spot, status, hoursFromNow) {
  const start = now + hoursFromNow * hour;
  return {
    parkingSpotID: { spotLocation: spot },
    reservationStatus: status,
    reservationStartTime: new Date(start).toISOString(),
    reservationEndTime: new Date(start + hour).toISOString()
  };
}

function reservationMessage() {
  return document.getElementById("upcoming-reservation").textContent.trim();
}

async function loadUpcomingReservation() {
  require("../js/upcoming-reservation.js");
  await Promise.resolve();
}

beforeEach(() => {
  jest.resetModules();
  jest.spyOn(Date, "now").mockReturnValue(now);
  const page = new DOMParser().parseFromString(dashboard, "text/html");
  document.body.innerHTML = page.body.innerHTML;
  localStorage.setItem("token", token);
  localStorage.setItem("role", "driver");
  global.whereToGo = require("../js/auth.js").whereToGo;
  global.getFromApi = jest.fn();
});

afterEach(() => {
  jest.restoreAllMocks();
  localStorage.clear();
  delete global.whereToGo;
  delete global.getFromApi;
});

test("the dashboard shows the earliest future paid reservation", async () => {
  // The reply is unsorted and includes bookings that should never be shown here.
  getFromApi.mockResolvedValue({ reservations: [
    booking("Spot 04", "Paid", 6),
    booking("Spot 01", "Paid", -3),
    booking("Spot 02", "Unpaid", 1),
    booking("Spot 07", "Cancelled", 2),
    booking("Spot 03", "Paid", 3)
  ] });

  await loadUpcomingReservation();

  expect(getFromApi).toHaveBeenCalledWith("/reservations/mine", token);
  expect(reservationMessage()).toMatch(/^Spot 03 · .+/);
});

test("the dashboard explains when the driver has no upcoming reservation", async () => {
  getFromApi.mockResolvedValue({ reservations: [] });

  await loadUpcomingReservation();

  expect(reservationMessage()).toBe("No upcoming reservations.");
});

test("the dashboard shows an error when reservation history cannot load", async () => {
  getFromApi.mockRejectedValue(new Error("Connection lost"));

  await loadUpcomingReservation();

  expect(reservationMessage()).toBe("Couldn’t load your upcoming reservation.");
});

test("the dashboard does not request reservation history without a login", async () => {
  localStorage.clear();

  await loadUpcomingReservation();

  expect(getFromApi).not.toHaveBeenCalled();
});