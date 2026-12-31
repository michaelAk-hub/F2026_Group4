/** @jest-environment jsdom */
const fs = require("fs");
const path = require("path");
const html = fs.readFileSync(path.join(__dirname, "../my-reservations.html"), "utf8");
const find = selector => document.querySelector(selector);
const rows = () => Array.from(find("#reservations-table tbody").rows);
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const tab = name => Array.from(find("#filters").children).find(b => b.textContent === name).click();

function booking(spot, status, hour = 12) {
  return {
    _id: "r" + spot,
    parkingSpotID: { spotLocation: "Lot A - Spot " + spot },
    reservationStartTime: new Date(2099, 0, 5, hour),
    reservationEndTime: new Date(2099, 0, 5, hour + 1),
    reservationStatus: status,
    paymentID: { paymentAmount: 2, paymentStatus: {Paid: "Complete", Cancelled: "Refunded", Unpaid: "Incomplete"}[status] }
  };
}

async function open(list) {
  jest.resetModules();
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
  localStorage.setItem("token", "driver");
  find("#cancel-dialog").showModal = jest.fn();
  global.getFromApi = jest.fn(async url => url === "/reservations/mine" ? {reservations: list} : {payments: []});
  global.requestApi = jest.fn();
  global.postToApi = jest.fn();
  Object.assign(global, require("../js/toast"));
  require("../js/history");
  await settle();
}

function choose(value) {
  const dialog = find("#cancel-dialog");
  dialog.returnValue = value;
  dialog.dispatchEvent(new Event("close"));
}

afterEach(() => {
  jest.restoreAllMocks();
  localStorage.clear();
  delete global.getFromApi;
  delete global.requestApi;
  delete global.postToApi;
  delete global.showToast;
  delete global.hideToast;
  delete global.TOAST_TIME;
});

test("TC-MA44: keep or Escape leaves the booking untouched", async () => {
  await open([booking("05", "Paid")]);
  for (const value of ["keep", ""]) {
    find("tbody button").click();
    expect(find("#cancel-details").textContent).toContain("Lot A - Spot 05");
    expect(find("#cancel-effect").textContent).toMatch(/refund/);
    choose(value);
    expect(global.requestApi).not.toHaveBeenCalled();
    expect(rows()[0].cells[4].textContent).toContain("Upcoming");
  }
});

test("TC-MA45: paid cancellation keeps the details and refund in All and Cancelled only", async () => {
  await open([booking("05", "Paid")]);
  global.requestApi.mockResolvedValue({ refund: {amount: 2} });
  const details = rows()[0].textContent;
  find("tbody button").click();
  choose("cancel-booking");
  await settle();
  expect(global.requestApi).toHaveBeenCalledWith("DELETE", "/reservations/r05", undefined, "driver");
  expect(rows()[0].textContent).toBe(details.replace("UpcomingCancel", "RefundedCancelled"));
  expect(find("#reservations").textContent).not.toContain("Refund recorded");
  expect(find("tbody button")).toBeNull();
  expect(find(".toast").textContent).toContain("€2.00");
  for (const name of ["Upcoming", "Completed", "Cancelled", "All"]) {
    tab(name);
    expect(find(".toast")).toBeNull();
    expect(rows().length).toBe(["All","Cancelled"].includes(name) ? 1 : 0);
  }
  await open([booking("05", "Cancelled")]);
  tab("Cancelled");
  expect(rows()[0].textContent).toContain("€2.00RefundedCancelled");
  expect(find("tbody button")).toBeNull();
});

test("TC-MA46: unpaid cancellation removes just the selected hold, with no refund entry", async () => {
  await open([booking("02", "Unpaid"), booking("03", "Paid", 10)]);
  global.requestApi.mockResolvedValue({message: "Reservation cancelled. Nothing was charged."});
  find("tbody button").click();
  expect(find("#cancel-effect").textContent).toMatch(/removed/);
  choose("cancel-booking");
  await settle();
  expect(rows()).toHaveLength(1);
  expect(rows()[0].cells[0].textContent).toBe("03");
  expect(find(".toast").textContent).toMatch(/Nothing was charged/);
  tab("Cancelled");
  expect(rows()).toHaveLength(0);
  expect(find("#empty-message").textContent).toBe("No cancelled reservations.");
});

test("TC-MA47: past, active and cancelled bookings have no action", async () => {
  jest.spyOn(Date, "now").mockReturnValue(+new Date(2099, 0, 5, 12));
  await open([booking("01", "Paid", 10), booking("02", "Unpaid"), booking("03", "Paid"), booking("04", "Cancelled", 17)]);
  expect(rows()).toHaveLength(4);
  expect(find("tbody button")).toBeNull();
});

test("TC-MA48: start time passes while deciding, so no request is sent", async () => {
  const hold = booking("03", "Unpaid");
  await open([hold]);
  find("tbody button").click();
  jest.spyOn(Date, "now").mockReturnValue(+hold.reservationStartTime);
  choose("cancel-booking");
  await settle();
  expect(global.requestApi).not.toHaveBeenCalled();
  expect(find(".toast").textContent).toMatch(/already started/);
});

test("TC-MA49: a failure preserves the booking and lets the driver retry", async () => {
  await open([booking("02", "Paid")]);
  global.requestApi.mockRejectedValue(new Error("Cannot connect."));
  find("tbody button").click();
  choose("cancel-booking");
  await settle();
  expect(find(".toast").textContent).toMatch(/Cannot connect/);
  expect(rows()[0].textContent).toContain("Upcoming");
  expect(find("tbody button").disabled).toBe(false);
});

test("TC-MA50: disable duplicate actions and suppress a late success in a different tab", async () => {
  await open([booking("02", "Paid")]);
  let finish;
  global.requestApi.mockImplementation(() => new Promise(resolve => {finish = resolve;}));
  tab("Upcoming");
  find("tbody button").click();
  choose("cancel-booking");
  expect(find("tbody button").disabled).toBe(true);
  find("tbody button").click();
  tab("Completed");
  finish({refund: {amount: 2}});
  await settle();
  expect(global.requestApi).toHaveBeenCalledTimes(1);
  expect(find(".toast")).toBeNull();
  tab("Cancelled");
  expect(rows()).toHaveLength(1);
});

test("TC-MA51: same-day bookings sort by time as well as date", async () => {
  await open([booking("01", "Paid", 10), booking("02", "Paid", 15)]);
  expect(rows()[0].cells[0].textContent).toBe("02");
  find("#date-sort").value = "oldest";
  find("#date-sort").dispatchEvent(new Event("change"));
  expect(rows()[0].cells[0].textContent).toBe("01");
});

test("TC-MA52: finish interrupted confirmation without making a second payment", async () => {
  const paid = booking("05", "Unpaid");
  paid.paymentID.paymentStatus = "Complete";
  await open([paid]);
  global.postToApi.mockResolvedValue({reservation: {status: "Paid"}});
  expect(rows()[0].textContent).toContain("Awaiting confirmation");
  find("tbody button[aria-label^=Confirm]").click();
  await settle();
  expect(global.postToApi).toHaveBeenCalledTimes(1);
  expect(global.postToApi).toHaveBeenCalledWith("/reservations/r05/confirm", {}, "driver");
  expect(rows()[0].textContent).toContain("Upcoming");
});
