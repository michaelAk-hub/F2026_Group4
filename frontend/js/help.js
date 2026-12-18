// Help page - Stefania (Week 10)
// Everybody can open this page, also without logging in.
// It shows the menu and the questions that fit the user (driver, administrator or nobody),
// and the search box hides the questions that do not contain the words.

// the links of the menu for each kind of user
var DRIVER_LINKS = [
  ["dashboard.html", "Dashboard"],
  ["reservation.html", "Reserve"],
  ["my-reservations.html", "My Reservations"],
  ["profile.html", "Profile"]
];
var ADMIN_LINKS = [
  ["admin.html", "Admin"],
  ["admin-sensors.html", "Sensors"],
  ["admin-violations.html", "Violations"],
  ["reports.html", "Reports"]
];
var GUEST_LINKS = [
  ["login.html", "Login"],
  ["register.html", "Register"]
];

// gives the role of the user: "driver", "admin" or null (not logged in)
function getHelpRole() {
  if (!isLoggedIn()) {
    return null;
  }
  var role = getRole();
  if (role === "driver" || role === "admin") {
    return role;
  }
  return null;
}

// adds one link to the menu
function addMenuLink(menu, href, text) {
  var item = document.createElement("li");
  var link = document.createElement("a");
  link.href = href;
  link.textContent = text;
  item.appendChild(link);
  menu.appendChild(item);
  return link;
}

// fills the menu: the links of the role, then Help, then Logout
function buildMenu(role) {
  var menu = document.getElementById("help-menu");
  menu.innerHTML = "";

  var links = GUEST_LINKS;
  if (role === "driver") {
    links = DRIVER_LINKS;
  } else if (role === "admin") {
    links = ADMIN_LINKS;
  }

  for (var i = 0; i < links.length; i++) {
    addMenuLink(menu, links[i][0], links[i][1]);
  }

  // Help is the page we are on
  var help = addMenuLink(menu, "help.html", "Help");
  help.className = "active";

  // only a logged in user can log out
  if (role !== null) {
    var logoutLink = addMenuLink(menu, "login.html", "Logout");
    logoutLink.addEventListener("click", function (event) {
      event.preventDefault();
      logout();
    });
  }
}

// a driver does not need the administrator questions and the other way round.
// Somebody who is not logged in sees all of them.
function showSections(role) {
  document.getElementById("driver-help").hidden = role === "admin";
  document.getElementById("admin-help").hidden = role === "driver";
}

// hides the questions that do not contain the text. Gives back how many are shown.
function filterQuestions(text) {
  var words = text.trim().toLowerCase();
  var questions = document.querySelectorAll(".help-question");
  var shown = 0;

  for (var i = 0; i < questions.length; i++) {
    var question = questions[i];
    var section = question.closest(".help-section");

    // questions in a hidden section (for example the admin questions for a driver) do not count
    if (section.hidden) {
      continue;
    }

    var matches = question.textContent.toLowerCase().indexOf(words) !== -1;
    question.hidden = !matches;
    if (matches) {
      shown = shown + 1;
    }
  }

  // tell the user what happened (also read by screen readers, role="status")
  var result = document.getElementById("help-search-result");
  if (words === "") {
    result.textContent = "";
  } else if (shown === 0) {
    result.textContent = "No question matches \"" + text.trim() + "\".";
  } else if (shown === 1) {
    result.textContent = "1 question found.";
  } else {
    result.textContent = shown + " questions found.";
  }
  return shown;
}

// called at the end of help.html
function setupHelp() {
  var role = getHelpRole();
  buildMenu(role);
  showSections(role);

  var search = document.getElementById("help-search");
  search.addEventListener("input", function () {
    filterQuestions(search.value);
  });
}

// lets the Jest tests use the functions (the browser ignores this)
if (typeof module !== "undefined") {
  module.exports = { getHelpRole, buildMenu, showSections, filterQuestions, setupHelp };
}
