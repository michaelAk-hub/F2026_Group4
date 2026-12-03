// Spot details panel, status filter and legend - Stefania (Week 3)
// Week 5: the "+ RESERVE A SPOT" button uses the chosen spot (quickReserve)
// Week 8: the spots can be used with the keyboard (Tab, then Enter or Space)
// Maria's map.js draws the spots inside #map and draws them again every
// 2 seconds with the newest data. This file works on top of her map.

var STATUSES = ["empty", "occupied", "reserved", "unknown"];
var currentFilter = "all"; // the legend button the user chose
var selectedId = null;     // the spot the user clicked (its data-spot-id)
var focusedId = null;      // the spot that has the keyboard focus (its data-spot-id)

// "empty" -> "Empty"
function statusName(status) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

// which of the 4 status classes a spot has
function getStatus(spot) {
  for (var i = 0; i < STATUSES.length; i++) {
    if (spot.classList.contains(STATUSES[i])) {
      return STATUSES[i];
    }
  }
  return "unknown";
}

function statusMessage(status) {
  if (status === "empty") {
    return "This spot is free. You can reserve it.";
  }
  if (status === "occupied") {
    return "A car is parked here.";
  }
  if (status === "reserved") {
    return "Another driver has reserved this spot.";
  }
  return "No data from the sensor of this spot.";
}

function findSpotById(id) {
  var spots = document.querySelectorAll("#map .spot");
  for (var i = 0; i < spots.length; i++) {
    if (spots[i].dataset.spotId === id) {
      return spots[i];
    }
  }
  return null;
}

// RQ07: show the details of the spot the user clicked
function showSpotDetails(spot) {
  var status = getStatus(spot);
  selectedId = spot.dataset.spotId;

  document.getElementById("detail-id").textContent = spot.textContent.trim();
  document.getElementById("detail-status").textContent = statusName(status);
  document.getElementById("detail-message").textContent = statusMessage(status);

  // the Reserve link is only for free spots
var reserveLink = document.getElementById("detail-reserve");
reserveLink.hidden = status !== "empty";
reserveLink.href = "reservation.html?spotId=" + encodeURIComponent(selectedId);

  document.getElementById("detail-empty").hidden = true;
  document.getElementById("detail-info").hidden = false;

  // mark the clicked spot on the map
  var old = document.querySelector("#map .spot.selected");
  if (old) {
    old.classList.remove("selected");
  }
  spot.classList.add("selected");
}

// go back to "Click on a spot..."
function hideSpotDetails() {
  selectedId = null;
  document.getElementById("detail-empty").textContent = "Click on a spot to see its details.";
  document.getElementById("detail-empty").hidden = false;
  document.getElementById("detail-info").hidden = true;
}

// show only the spots with this status ("all" shows every spot)
function filterSpots(status) {
  currentFilter = status;

  var spots = document.querySelectorAll("#map .spot");
  for (var i = 0; i < spots.length; i++) {
    if (status === "all" || spots[i].classList.contains(status)) {
      spots[i].classList.remove("hidden-spot");
    } else {
      spots[i].classList.add("hidden-spot");
    }
  }

  // the button of the chosen filter becomes active
  var buttons = document.querySelectorAll("#legend button");
  for (var j = 0; j < buttons.length; j++) {
    if (buttons[j].dataset.status === status) {
      buttons[j].classList.add("active");
      buttons[j].setAttribute("aria-pressed", "true"); // screen readers hear "pressed"
    } else {
      buttons[j].classList.remove("active");
      buttons[j].setAttribute("aria-pressed", "false");
    }
  }
}

// Week 8 (WCAG 2.1.1): a div cannot get the keyboard focus by itself.
// tabindex 0 puts every spot in the Tab order and role "button" tells
// screen readers that it can be pressed. (Maria's map already gives each
// spot an aria-label with its location and status.)
function makeSpotsFocusable() {
  var spots = document.querySelectorAll("#map .spot");
  for (var i = 0; i < spots.length; i++) {
    spots[i].tabIndex = 0;
    spots[i].setAttribute("role", "button");
  }
}

// After Maria's map draws new spots, the old ones (with our classes) are gone.
// So we use the filter again and show the newest status of the clicked spot.
function refreshSpots() {
  makeSpotsFocusable();
  filterSpots(currentFilter);

  if (selectedId !== null) {
    var spot = findSpotById(selectedId);
    if (spot) {
      showSpotDetails(spot);
    } else {
      hideSpotDetails();
    }
  }

  // the old spot with the focus is gone, so the keyboard user would be
  // sent back to the top of the page: we give the focus to the new spot
  var nobodyHasFocus = document.activeElement === null || document.activeElement === document.body;
  if (focusedId !== null && nobodyHasFocus) {
    var again = findSpotById(focusedId);
    if (again && !again.classList.contains("hidden-spot")) {
      again.focus();
    }
  }
}

// Week 5: the "+ RESERVE A SPOT" button at the top of the dashboard.
// The reservation page needs a spot, so we only go there with a free spot.
// Gives back the address to go to, or null when the driver must choose a spot first.
function quickReserve() {
  var spot = null;
  if (selectedId !== null) {
    spot = findSpotById(selectedId);
  }

  if (spot && getStatus(spot) === "empty") {
    return "reservation.html?spotId=" + encodeURIComponent(selectedId);
  }

  // no free spot chosen: show only the free spots and tell the driver what to do
  filterSpots("empty");
  hideSpotDetails();
  document.getElementById("detail-empty").textContent = "Choose a green spot on the map, then click RESERVE THIS SPOT.";

  // move the page down to the map (the Jest page cannot scroll, so we check first)
  var section = document.getElementById("map-section");
  if (section.scrollIntoView) {
    section.scrollIntoView({ behavior: "smooth" });
  }
  return null;
}

// the dashboard calls this once when the page opens
function setupSpots() {
  var map = document.getElementById("map");

  // one click listener for the whole map, so new spots also work
  map.addEventListener("click", function (event) {
    var spot = event.target.closest(".spot");
    if (spot) {
      showSpotDetails(spot);
    }
  });

  // Week 8: Enter or Space on a spot does the same as a click
  map.addEventListener("keydown", function (event) {
    var spot = event.target.closest(".spot");
    if (spot && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault(); // Space would scroll the page
      showSpotDetails(spot);
    }
  });

  // remember which spot has the focus, so refreshSpots can give it back
  map.addEventListener("focusin", function (event) {
    var spot = event.target.closest(".spot");
    focusedId = spot ? spot.dataset.spotId : null;
  });
  map.addEventListener("focusout", function () {
    // The browser also says "focus out" when the redraw removes the spot.
    // So we wait a moment: after a redraw refreshSpots has already given the
    // focus back to the new spot. If the focus is still outside the map,
    // the user really left the map.
    setTimeout(function () {
      if (!map.contains(document.activeElement)) {
        focusedId = null;
      }
    }, 0);
  });

  var buttons = document.querySelectorAll("#legend button");
  for (var i = 0; i < buttons.length; i++) {
    buttons[i].addEventListener("click", function () {
      filterSpots(this.dataset.status);
    });
  }

  // the "+ RESERVE A SPOT" button does not open the page by itself any more
  document.querySelector("#quick-actions a.btn").addEventListener("click", function (event) {
    event.preventDefault();
    var address = quickReserve();
    if (address !== null) {
      window.location.href = address;
    }
  });

  // the browser calls refreshSpots every time the spots in #map are replaced
  var observer = new MutationObserver(refreshSpots);
  observer.observe(map, { childList: true });
  makeSpotsFocusable();
}

// lets the Jest tests use the functions (the browser ignores this)
if (typeof module !== "undefined") {
  module.exports = { statusName, getStatus, statusMessage, findSpotById, showSpotDetails, hideSpotDetails, filterSpots, makeSpotsFocusable, refreshSpots, quickReserve, setupSpots };
}
