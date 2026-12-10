// A link still set to "#" is not ready yet: grey it out instead of jumping to the top of the page.
document.querySelectorAll("[data-link]").forEach(function (link) {
  if (link.getAttribute("href") === "#") {
    link.setAttribute("aria-disabled", "true");
    link.setAttribute("tabindex", "-1");
    link.title = "Coming soon";
    link.addEventListener("click", function (e) { e.preventDefault(); });
  } else {
    link.rel = "noopener";
  }
});


// On phones the header links fold into a menu button. Without this script the links stay visible.
document.documentElement.classList.add("js");
var menuButton = document.querySelector(".menu-button");
if (menuButton) {
  var header = menuButton.closest(".top");
  var setOpen = function (open) { header.classList.toggle("open", open); menuButton.setAttribute("aria-expanded", String(open)); };
  menuButton.addEventListener("click", function () { setOpen(!header.classList.contains("open")); });
  header.querySelectorAll("nav a").forEach(function (a) { a.addEventListener("click", function () { setOpen(false); }); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") setOpen(false); });
  document.addEventListener("click", function (e) { if (!header.contains(e.target)) setOpen(false); });
}
