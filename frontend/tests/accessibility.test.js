/**
 * @jest-environment jsdom
 */
// Accessibility (WCAG 2.1) checks on every page - Stefania (Week 8)
// Each .html file of the frontend is loaded and checked for the basic rules
// that Lighthouse also checks: language, title, one h1, a main part,
// a label for every input and a name for every button and link.
// Also: an aria-label only on elements that are allowed to have one.

const fs = require("fs");
const path = require("path");

const folder = path.join(__dirname, "..");

// all pages of the frontend, also the ones added later
const pages = [];
const files = fs.readdirSync(folder);
for (let i = 0; i < files.length; i++) {
  if (files[i].endsWith(".html")) {
    pages.push(files[i]);
  }
}

function loadPage(page) {
  const html = fs.readFileSync(path.join(folder, page), "utf8");
  document.documentElement.innerHTML = html;
  // innerHTML does not copy the lang of <html>, so we read it from the file
  const lang = html.match(/<html[^>]*lang="([^"]+)"/);
  return lang ? lang[1] : "";
}

// the text a screen reader says for a form field
function labelOf(field) {
  if (field.getAttribute("aria-label")) {
    return field.getAttribute("aria-label");
  }
  if (field.getAttribute("aria-labelledby")) {
    const ids = field.getAttribute("aria-labelledby").split(" ");
    let text = "";
    for (let i = 0; i < ids.length; i++) {
      const el = document.getElementById(ids[i]);
      text = text + (el ? el.textContent : "");
    }
    return text.trim();
  }
  if (field.id) {
    const label = document.querySelector('label[for="' + field.id + '"]');
    if (label) {
      return label.textContent.trim();
    }
  }
  const around = field.closest("label");
  return around ? around.textContent.trim() : "";
}

test("there are pages to check", () => {
  expect(pages.length).toBeGreaterThan(5);
});

for (let p = 0; p < pages.length; p++) {
  const page = pages[p];

  describe(page, () => {
    test("has a language and a title", () => {
      const lang = loadPage(page);
      expect(lang).toBe("en");
      expect(document.title.trim()).not.toBe("");
    });

    test("has exactly one h1 and a main part", () => {
      loadPage(page);
      expect(document.querySelectorAll("h1").length).toBe(1);
      expect(document.querySelector("main")).not.toBeNull();
    });

    test("every input, select and textarea has a label (WCAG 1.3.1, 4.1.2)", () => {
      loadPage(page);
      const fields = document.querySelectorAll("input, select, textarea");
      for (let i = 0; i < fields.length; i++) {
        const type = fields[i].getAttribute("type");
        if (type === "hidden" || type === "submit" || type === "button") {
          continue;
        }
        // the id is in the message, so a failing test says which field
        expect((fields[i].id || fields[i].name) + ": " + labelOf(fields[i])).not.toBe((fields[i].id || fields[i].name) + ": ");
      }
    });

    test("every button and link has a name", () => {
      loadPage(page);
      const controls = document.querySelectorAll("button, a[href]");
      for (let i = 0; i < controls.length; i++) {
        const name = controls[i].textContent.trim() || controls[i].getAttribute("aria-label") || "";
        expect(name).not.toBe("");
      }
    });

    test("aria-label is only used on elements that can have a name (Lighthouse: prohibited ARIA)", () => {
      loadPage(page);
      // a plain div or span has no role, so screen readers ignore its aria-label
      const plain = ["DIV", "SPAN", "P", "B", "I", "SMALL", "LI", "UL", "OL"];
      const named = document.querySelectorAll("[aria-label], [aria-labelledby]");
      for (let i = 0; i < named.length; i++) {
        if (plain.includes(named[i].tagName)) {
          expect((named[i].id || named[i].className) + " role=" + named[i].getAttribute("role")).not.toBe((named[i].id || named[i].className) + " role=null");
        }
      }
    });

    test("no id is used twice", () => {
      loadPage(page);
      const seen = {};
      const all = document.querySelectorAll("[id]");
      for (let i = 0; i < all.length; i++) {
        expect(seen[all[i].id]).toBeUndefined();
        seen[all[i].id] = true;
      }
    });

    test("every error text under a field is linked to that field", () => {
      loadPage(page);
      const errors = document.querySelectorAll(".error[data-for]");
      for (let i = 0; i < errors.length; i++) {
        const field = document.getElementById(errors[i].dataset.for);
        if (field) {
          expect(field.getAttribute("aria-describedby")).toContain(errors[i].id);
        }
      }
    });
  });
}

// the spots of the admin map are drawn later by admin-dashboard.js (Michalis),
// so they are checked here after drawing them with example data
test("admin map: every spot has a role, so its aria-label is read (Week 8)", () => {
  loadPage("admin.html");
  const dashboard = require("../js/admin-dashboard");
  dashboard.applySnapshot({
    total: 2,
    counts: {},
    spots: [
      { id: "s1", location: "Lot A - Spot 01", status: "empty" },
      { id: "s2", location: "Lot A - Spot 02", status: "reserved" }
    ]
  });
  const tiles = document.querySelectorAll("#admin-map .spot");
  expect(tiles.length).toBe(2);
  for (let i = 0; i < tiles.length; i++) {
    expect(tiles[i].getAttribute("role")).toBe("img");
    expect(tiles[i].getAttribute("aria-label")).toContain("Spot");
  }
  expect(document.getElementById("admin-map").getAttribute("role")).toBe("group");
});
