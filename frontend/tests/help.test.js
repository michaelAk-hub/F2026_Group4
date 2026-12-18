/**
 * @jest-environment jsdom
 */
// Tests for the Help page - Stefania (Week 10)
// The page is loaded from help.html. The scripts do not run here, so the functions of
// auth.js are given to help.js by hand, and logout is replaced to see if it is called.

const fs = require("fs");
const path = require("path");
const auth = require("../js/auth");
const help = require("../js/help");

function loadHelpPage() {
  const html = fs.readFileSync(path.join(__dirname, "..", "help.html"), "utf8");
  document.documentElement.innerHTML = html;
}

// the text of every link in the menu, in order
function menuTexts() {
  const links = document.querySelectorAll("#help-menu a");
  const texts = [];
  for (let i = 0; i < links.length; i++) {
    texts.push(links[i].textContent);
  }
  return texts;
}

// how many questions are not hidden (also the ones in a hidden section count as hidden)
function visibleQuestions() {
  const questions = document.querySelectorAll(".help-question");
  let count = 0;
  for (let i = 0; i < questions.length; i++) {
    if (!questions[i].hidden && !questions[i].closest(".help-section").hidden) {
      count++;
    }
  }
  return count;
}

// logs in as a driver or administrator (or nobody with null) and opens the page
function openAs(role) {
  localStorage.clear();
  if (role !== null) {
    localStorage.setItem("token", "test-token");
    localStorage.setItem("role", role);
  }
  loadHelpPage();
  help.setupHelp();
}

beforeEach(() => {
  global.isLoggedIn = auth.isLoggedIn;
  global.getRole = auth.getRole;
  global.logout = jest.fn();
});

afterEach(() => {
  localStorage.clear();
  delete global.isLoggedIn;
  delete global.getRole;
  delete global.logout;
});

// TC-S53
describe("help.html", () => {
  beforeEach(() => {
    loadHelpPage();
  });

  test("has a search box with a label and three sections of questions", () => {
    expect(document.querySelector('label[for="help-search"]')).not.toBeNull();
    expect(document.getElementById("driver-help")).not.toBeNull();
    expect(document.getElementById("admin-help")).not.toBeNull();
    expect(document.getElementById("account-help")).not.toBeNull();
  });

  test("every question has a question and an answer", () => {
    const questions = document.querySelectorAll(".help-question");
    expect(questions.length).toBeGreaterThanOrEqual(10);
    for (let i = 0; i < questions.length; i++) {
      expect(questions[i].querySelector("summary").textContent.trim()).toMatch(/\?$/);
      expect(questions[i].querySelector("p").textContent.trim().length).toBeGreaterThan(20);
    }
  });

  test("the answers say the same rules as the system", () => {
    const text = document.body.textContent.replace(/\s+/g, " ");
    expect(text).toContain("€2 per hour"); // reservationController.js PRICE_PER_HOUR
    expect(text).toContain("15 minutes to pay"); // reservationJob.js HOLD_MINUTES
    expect(text).toContain("at most 24 hours"); // reservationController.js MAX_HOURS
    expect(text).toContain("MM/YY"); // paymentService.js
  });

  test("loads auth.js before help.js", () => {
    const scripts = document.querySelectorAll("script[src]");
    expect(scripts[0].getAttribute("src")).toBe("js/auth.js");
    expect(scripts[1].getAttribute("src")).toBe("js/help.js");
  });
});

// TC-S54
describe("not logged in", () => {
  test("the menu has Login, Register and Help, but no Logout", () => {
    openAs(null);
    expect(menuTexts()).toEqual(["Login", "Register", "Help"]);
    expect(document.querySelector("#help-menu a.active").getAttribute("href")).toBe("help.html");
  });

  test("all three sections are shown", () => {
    openAs(null);
    expect(document.getElementById("driver-help").hidden).toBe(false);
    expect(document.getElementById("admin-help").hidden).toBe(false);
    expect(document.getElementById("account-help").hidden).toBe(false);
  });

  test("an unknown role is treated like not logged in", () => {
    openAs("visitor");
    expect(help.getHelpRole()).toBe(null);
    expect(menuTexts()).toEqual(["Login", "Register", "Help"]);
  });
});

// TC-S55
describe("driver", () => {
  test("the menu has the driver pages, Help and Logout at the end", () => {
    openAs("driver");
    expect(menuTexts()).toEqual(["Dashboard", "Reserve", "My Reservations", "Profile", "Help", "Logout"]);
  });

  test("the administrator questions are hidden", () => {
    openAs("driver");
    expect(document.getElementById("driver-help").hidden).toBe(false);
    expect(document.getElementById("admin-help").hidden).toBe(true);
    expect(document.getElementById("account-help").hidden).toBe(false);
  });
});

// TC-S56
describe("administrator", () => {
  test("the menu has the administrator pages, Help and Logout at the end", () => {
    openAs("admin");
    expect(menuTexts()).toEqual(["Admin", "Sensors", "Violations", "Reports", "Help", "Logout"]);
  });

  test("the driver questions are hidden", () => {
    openAs("admin");
    expect(document.getElementById("driver-help").hidden).toBe(true);
    expect(document.getElementById("admin-help").hidden).toBe(false);
  });
});

// TC-S57
describe("links", () => {
  test("every link of the menu goes to a page that exists, for every role", () => {
    const roles = [null, "driver", "admin"];
    for (let r = 0; r < roles.length; r++) {
      openAs(roles[r]);
      const links = document.querySelectorAll("a");
      for (let i = 0; i < links.length; i++) {
        const file = path.join(__dirname, "..", links[i].getAttribute("href"));
        expect(fs.existsSync(file)).toBe(true);
      }
    }
  });

  test("Logout calls logout() and does not follow the link", () => {
    openAs("driver");
    const links = document.querySelectorAll("#help-menu a");
    const logoutLink = links[links.length - 1];
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    logoutLink.dispatchEvent(click);
    expect(global.logout).toHaveBeenCalledTimes(1);
    expect(click.defaultPrevented).toBe(true);
  });
});

// TC-S58
describe("search", () => {
  test("shows only the questions with the words, big or small letters", () => {
    openAs(null);
    const shown = help.filterQuestions("CARD");
    expect(shown).toBe(visibleQuestions());
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(document.querySelectorAll(".help-question").length);
    expect(document.getElementById("help-search-result").textContent).toBe(shown + " questions found.");
  });

  test("says when one question or no question matches", () => {
    openAs(null);
    expect(help.filterQuestions("keyboard")).toBe(1);
    expect(document.getElementById("help-search-result").textContent).toBe("1 question found.");

    expect(help.filterQuestions("  helicopter ")).toBe(0);
    expect(visibleQuestions()).toBe(0);
    expect(document.getElementById("help-search-result").textContent).toBe('No question matches "helicopter".');
  });

  test("an empty search shows all the questions again", () => {
    openAs(null);
    help.filterQuestions("helicopter");
    const shown = help.filterQuestions("");
    expect(shown).toBe(document.querySelectorAll(".help-question").length);
    expect(document.getElementById("help-search-result").textContent).toBe("");
  });

  test("a driver does not find the administrator questions", () => {
    openAs("driver");
    const driverFinds = help.filterQuestions("sensor");
    openAs(null);
    const everybodyFinds = help.filterQuestions("sensor");
    expect(driverFinds).toBe(1); // only "What do the colours on the map mean?"
    expect(everybodyFinds).toBeGreaterThan(driverFinds);
  });

  test("typing in the search box filters the questions", () => {
    openAs(null);
    const search = document.getElementById("help-search");
    search.value = "keyboard";
    search.dispatchEvent(new Event("input"));
    expect(visibleQuestions()).toBe(1);
  });
});
