// Week 8 (Maria Antoniou): Show the driver's next paid reservation (BUG-W8-02).
(async function showUpcomingReservation() {
  // The dashboard handles redirects. Only request reservations for signed-in drivers.
  if (whereToGo("driver") !== null) return;

  const message = document.getElementById("upcoming-reservation");

  try {
    // The backend uses the token to return only this driver's reservations.
    const token = localStorage.getItem("token");
    const { reservations } = await getFromApi("/reservations/mine", token);
    if (!Array.isArray(reservations)) {
      throw new Error("Unexpected reservation history format.");
    }

    // Keep the paid booking with the earliest future start, regardless of API order.
    const now = Date.now();
    let nextReservation;
    let nextStart = Infinity;

    for (const reservation of reservations) {
      if (reservation.reservationStatus !== "Paid") continue;

      const start = Date.parse(reservation.reservationStartTime);
      const end = Date.parse(reservation.reservationEndTime);
      if (start > now && start < nextStart && end > start) {
        nextReservation = reservation;
        nextStart = start;
      }
    }

    if (!nextReservation) {
      message.textContent = "No upcoming reservations.";
      return;
    }

    // Format both booking times in the browser's local time zone.
    const dateTime = new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short"
    });
    const end = Date.parse(nextReservation.reservationEndTime);
    const spot = nextReservation.parkingSpotID?.spotLocation || "Unknown spot";
    message.textContent = `${spot} · ${dateTime.formatRange(nextStart, end)}`;
  } catch (error) {
    message.textContent = "Couldn’t load your upcoming reservation.";
  }
})();
