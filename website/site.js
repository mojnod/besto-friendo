// A link still set to "#" is not ready yet: grey it out instead of jumping to the top of the page.
document.querySelectorAll("[data-link]").forEach(function (link) {
  if (link.getAttribute("href") === "#") {
    link.setAttribute("aria-disabled", "true");
    link.setAttribute("tabindex", "-1");
    link.title = "Coming soon";
  } else {
    link.rel = "noopener";
  }
});

