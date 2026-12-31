// Adjustable navigation width, shared by driver and administrator pages.
(function () {
  const sidebar = document.querySelector(".app > .sidebar");
  if (!sidebar) return;

  const app = sidebar.parentElement;
  const min = 168;
  const defaultMax = 230;
  const storageKey = "parkingSidebarWidth";
  let preferred;

  try {
    preferred = Number(localStorage.getItem(storageKey)) || null;
  } catch {
    // Resizing still works when browser storage is unavailable.
  }

  sidebar.id = sidebar.id || "parking-sidebar";
  const handle = document.createElement("div");
  handle.className = "sidebar-resizer";
  handle.tabIndex = 0;
  handle.setAttribute("role", "separator");
  handle.setAttribute("aria-label", "Adjust navigation width");
  handle.setAttribute("aria-orientation", "vertical");
  handle.setAttribute("aria-controls", sidebar.id);
  handle.title = "Drag to resize the sidebar, or use the arrow keys";
  sidebar.appendChild(handle);

  // The maximum also depends on the window, leaving space for the main page.
  function maximum() {
    return Math.max(min, Math.min(300, Math.floor(window.innerWidth * 0.32)));
  }

  function applyWidth() {
    const automatic = Math.min(defaultMax, Math.round(window.innerWidth * 0.23));
    const width = Math.max(min, Math.min(maximum(), preferred ?? automatic));
    app.style.setProperty("--sidebar-width", width + "px");
    handle.setAttribute("aria-valuemin", String(min));
    handle.setAttribute("aria-valuemax", String(maximum()));
    handle.setAttribute("aria-valuenow", String(width));
  }

  function resizeTo(width) {
    preferred = Math.max(min, Math.min(maximum(), Math.round(width)));
    applyWidth();
  }

  function rememberWidth() {
    try {
      localStorage.setItem(storageKey, String(preferred));
    } catch {
      // The current page still retains the adjusted width.
    }
  }

  let startX, startWidth;
  handle.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary) return;
    startX = event.clientX;
    startWidth = sidebar.getBoundingClientRect().width;
    handle.setPointerCapture(event.pointerId);
    app.classList.add("sidebar-resizing");
    event.preventDefault();
  });
  handle.addEventListener("pointermove", event => {
    if (!app.classList.contains("sidebar-resizing")) return;
    resizeTo(startWidth + event.clientX - startX);
  });
  handle.addEventListener("lostpointercapture", () => {
    if (!app.classList.contains("sidebar-resizing")) return;
    app.classList.remove("sidebar-resizing");
    if (preferred !== null && preferred !== undefined) rememberWidth();
  });

  handle.addEventListener("keydown", event => {
    const width = Number(handle.getAttribute("aria-valuenow"));
    const next = {
      ArrowLeft: width - 10,
      ArrowRight: width + 10,
      Home: min,
      End: maximum()
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    resizeTo(next);
    rememberWidth();
  });

  window.addEventListener("resize", applyWidth);
  applyWidth();
})();
