/** @jest-environment jsdom */
const fs = require("fs");
const path = require("path");
const frontend = path.join(__dirname, "..");
const find = selector => document.querySelector(selector);
const initialWidth = window.innerWidth;

function loadPage(name) {
  const html = fs.readFileSync(path.join(frontend, name), "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
}
function resizeWindow(width) {
  window.innerWidth = width;
  window.dispatchEvent(new Event("resize"));
}
function key(name) {
  find(".sidebar-resizer").dispatchEvent(new KeyboardEvent("keydown", {key: name, bubbles: true}));
}
function width() {
  return Number(find(".sidebar-resizer").getAttribute("aria-valuenow"));
}
beforeEach(() => {
  jest.resetModules();
});
afterEach(() => {
  localStorage.clear();
  window.innerWidth = initialWidth;
  jest.restoreAllMocks();
  delete global.API_BASE_URL;
  delete global.fetch;
  delete global.postToApi;
});

test("every page with a sidebar includes the shared width control once", () => {
  for (const file of fs.readdirSync(frontend).filter(f => f.endsWith(".html"))) {
    loadPage(file);
    if (find(".sidebar")) expect(document.querySelectorAll('script[src="js/sidebar.js"]')).toHaveLength(1);
  }
});

test("navigation can shrink and grow within limits, and keeps all labels", () => {
  resizeWindow(1280);
  loadPage("dashboard.html");
  const links = Array.from(document.querySelectorAll(".menu-links a"), a => a.textContent);
  require("../js/sidebar");
  expect(width()).toBe(230);
  key("Home");
  expect(width()).toBe(168);
  key("ArrowLeft");
  expect(width()).toBe(168);
  key("ArrowRight");
  expect(width()).toBe(178);
  key("End");
  expect(width()).toBe(300);
  key("ArrowRight");
  expect(width()).toBe(300);
  expect(Array.from(document.querySelectorAll(".menu-links a"), a => a.textContent)).toEqual(links);
  expect(find(".sidebar-resizer").getAttribute("aria-controls")).toBe(find(".sidebar").id);
});

test("a narrower window limits a saved width but a large window restores it", () => {
  localStorage.setItem("parkingSidebarWidth", "280");
  resizeWindow(1280);
  loadPage("reservation.html");
  require("../js/sidebar");
  expect(width()).toBe(280);
  resizeWindow(640);
  expect(width()).toBe(204);
  expect(localStorage.getItem("parkingSidebarWidth")).toBe("280");
  resizeWindow(1280);
  expect(width()).toBe(280);
  key("Home");
  expect(localStorage.getItem("parkingSidebarWidth")).toBe("168");
});

test("creating a reservation hides the action, keeps a readable status and enables the existing payment flow", async () => {
  loadPage("reservation.html");
  window.history.replaceState({}, "", "/reservation.html?spotId=01");
  localStorage.setItem("token", "test-token");
  localStorage.setItem("role", "driver");
  global.API_BASE_URL = "/api";
  global.fetch = jest.fn(async () => ({
    ok: true, json: async () => ({spots: [{id:"01", location:"Lot A - Spot 01", status:"empty"}]})
  }));
  global.postToApi = jest.fn(async () => ({
    reservation: {id:"r1", paymentId:"p1"}, message:"Reservation created. Please pay to confirm it."
  }));
  require("../js/reserve");
  find("#create-reservation").click();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(find("#create-reservation").hidden).toBe(true);
  expect(find("#reservation-message strong").textContent).toBe("Reservation created");
  expect(find("#reservation-message").textContent).toBe("Reservation created Please pay to confirm it.");
  expect(find("#payment-form").dataset.reservationId).toBe("r1");
  expect(find("#payment-form").dataset.paymentId).toBe("p1");
  expect(document.activeElement).toBe(find("#cardName"));
  expect(find("#pay-button").disabled).toBe(false);
  expect(global.postToApi).toHaveBeenCalledTimes(1);
});
