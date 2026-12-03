/**
 * @jest-environment jsdom
 */
// Tests for the violations review page - Stefania (Week 8, for the Week 7 page)
// The page is loaded from admin-violations.html. The scripts do not run here, so
// requestApi (api.js) is replaced with a fake server and showToast comes from toast.js.

const fs = require("fs");
const path = require("path");
const toast = require("../js/toast");
const violations = require("../js/admin-violations");

// what GET /api/violations gives back (only open violations)
const openViolations = [
  { id: "v1", type: "Unpaid parking", date: "2026-11-27T19:05:00.000Z", status: "Unresolved", spotLocation: "Lot A - Spot 05" },
  { id: "v2", type: "Unauthorized parking", date: "2026-11-28T08:30:00.000Z", status: "Unresolved", spotLocation: "Lot A - Spot 12" }
];

// the fake server: GET gives the list, PUT closes the violation
function fakeServer(putAnswer) {
  global.requestApi = jest.fn(async (method, url, data) => {
    if (method === "GET") {
      return { violations: openViolations };
    }
    if (putAnswer) {
      throw new Error(putAnswer);
    }
    return { message: data.status === "Resolved" ? "Violation resolved." : "Violation dismissed." };
  });
}

function rows() {
  return document.querySelectorAll("#violations-list tr");
}

function toastTexts() {
  const toasts = document.querySelectorAll("#toast-area .toast span");
  const texts = [];
  for (let i = 0; i < toasts.length; i++) {
    texts.push(toasts[i].textContent);
  }
  return texts;
}

// load the list and click Review on the first row
async function openFirstReview() {
  await violations.loadViolations();
  rows()[0].querySelector("button").click();
}

beforeEach(() => {
  const html = fs.readFileSync(path.join(__dirname, "..", "admin-violations.html"), "utf8");
  document.documentElement.innerHTML = html;
  localStorage.setItem("token", "admin-token");
  global.showToast = toast.showToast;
  fakeServer(null);
  violations.closeReview();
});

afterEach(() => {
  delete global.requestApi;
  localStorage.clear();
});

describe("list of open violations (RQ19)", () => {
  test("GET /violations with the admin token fills one row per violation", async () => {
    await violations.loadViolations();
    expect(global.requestApi).toHaveBeenCalledWith("GET", "/violations", undefined, "admin-token");
    expect(rows().length).toBe(2);
    const cells = rows()[0].querySelectorAll("td");
    expect(cells[0].textContent).toBe("Lot A - Spot 05");
    expect(cells[1].textContent).toBe("Unpaid parking");
    expect(cells[3].querySelector("button").textContent).toBe("Review");
    expect(document.getElementById("violations-table").hidden).toBe(false);
  });

  test("with no open violations the page says so and hides the table", async () => {
    global.requestApi = jest.fn(async () => ({ violations: [] }));
    await violations.loadViolations();
    expect(document.getElementById("violations-table").hidden).toBe(true);
    expect(document.getElementById("violations-status").textContent).toBe("There are no open violations.");
  });

  test("if the server fails, the message and a Retry button are shown", async () => {
    global.requestApi = jest.fn(async () => {
      throw new Error("Cannot connect to the server. Please try again later.");
    });
    const loaded = await violations.loadViolations();
    expect(loaded).toBe(false);
    expect(document.getElementById("violations-status").textContent).toContain("Cannot connect");
    expect(document.getElementById("retry-violations").hidden).toBe(false);
  });

  test("the date is shown as day/month/year hours:minutes, a wrong date as Unknown date", () => {
    const local = new Date(2026, 10, 27, 21, 5); // 27 Nov 2026 21:05 local time
    expect(violations.formatViolationDate(local.toISOString())).toBe("27/11/2026 21:05");
    expect(violations.formatViolationDate("not a date")).toBe("Unknown date");
    expect(violations.formatViolationDate(undefined)).toBe("Unknown date");
  });

  test("a violation without a spot or type still gets a row", () => {
    violations.addViolationRow({ id: "v3", date: "2026-11-27T19:05:00.000Z" });
    const cells = rows()[0].querySelectorAll("td");
    expect(cells[0].textContent).toBe("Unknown spot");
    expect(cells[1].textContent).toBe("Unknown violation");
  });
});

describe("reviewing a violation (RQ19)", () => {
  test("Review opens the box with the details of that violation", async () => {
    await openFirstReview();
    expect(document.getElementById("violation-review").hidden).toBe(false);
    expect(document.getElementById("review-details").textContent).toContain("Lot A - Spot 05");
    expect(document.getElementById("review-details").textContent).toContain("Unpaid parking");
  });

  test("the Resolve button calls the API and the row leaves the list", async () => {
    await openFirstReview();
    document.getElementById("violation-note").value = "  Driver paid at the office.  ";
    const saved = await violations.saveReview("Resolved");
    expect(saved).toBe(true);

    const call = global.requestApi.mock.calls[1];
    expect(call[0]).toBe("PUT");
    expect(call[1]).toBe("/violations/v1");
    expect(call[2]).toEqual({ status: "Resolved", note: "Driver paid at the office." });
    expect(call[3]).toBe("admin-token");

    expect(rows().length).toBe(1);
    expect(rows()[0].dataset.id).toBe("v2");
    expect(document.getElementById("violation-review").hidden).toBe(true);
    expect(toastTexts()).toEqual(["Violation resolved."]);
  });

  test("the Dismiss button sends Dismissed", async () => {
    await openFirstReview();
    document.getElementById("violation-note").value = "Sensor error.";
    await violations.saveReview("Dismissed");
    expect(global.requestApi.mock.calls[1][2].status).toBe("Dismissed");
    expect(toastTexts()).toEqual(["Violation dismissed."]);
  });

  test("after the last violation is closed, the page says there are no open violations", async () => {
    global.requestApi = jest.fn(async (method) => {
      if (method === "GET") {
        return { violations: [openViolations[0]] };
      }
      return { message: "Violation resolved." };
    });
    await openFirstReview();
    document.getElementById("violation-note").value = "Paid.";
    await violations.saveReview("Resolved");
    expect(rows().length).toBe(0);
    expect(document.getElementById("violations-status").textContent).toBe("There are no open violations.");
  });

  test("without a note nothing is sent and an error is shown", async () => {
    await openFirstReview();
    document.getElementById("violation-note").value = "   ";
    const saved = await violations.saveReview("Resolved");
    expect(saved).toBe(false);
    expect(document.getElementById("violation-review-error").textContent).toBe("Enter a review note.");
    expect(global.requestApi.mock.calls.length).toBe(1); // only the GET
  });

  test("a server error is shown, the row stays and the buttons work again", async () => {
    fakeServer("This violation is already closed.");
    await openFirstReview();
    document.getElementById("violation-note").value = "Paid.";
    const saved = await violations.saveReview("Resolved");
    expect(saved).toBe(false);
    expect(document.getElementById("violation-review-error").textContent).toContain("already closed");
    expect(rows().length).toBe(2);
    expect(document.getElementById("resolve-violation").disabled).toBe(false);
  });

  test("Cancel closes the box without sending anything", async () => {
    violations.setupViolations();
    await Promise.resolve();
    await openFirstReview();
    document.getElementById("cancel-review").click();
    expect(document.getElementById("violation-review").hidden).toBe(true);
    for (let i = 0; i < global.requestApi.mock.calls.length; i++) {
      expect(global.requestApi.mock.calls[i][0]).toBe("GET");
    }
  });

  test("clicking Resolve on the page saves the review", async () => {
    violations.setupViolations();
    await openFirstReview();
    document.getElementById("violation-note").value = "Paid.";
    document.getElementById("resolve-violation").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const puts = global.requestApi.mock.calls.filter((call) => call[0] === "PUT");
    expect(puts.length).toBe(1);
    expect(puts[0][2].status).toBe("Resolved");
  });
});

test("the page loads the scripts it needs, allows only admins and calls setupViolations()", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "admin-violations.html"), "utf8");
  const order = ["js/auth.js", "js/api.js", "js/toast.js", "js/admin-violations.js"];
  for (let i = 1; i < order.length; i++) {
    expect(html.indexOf('src="' + order[i] + '"')).toBeGreaterThan(html.indexOf('src="' + order[i - 1] + '"'));
  }
  expect(html).toContain('requireRole("admin")');
  expect(html).toContain("setupViolations()");
});
