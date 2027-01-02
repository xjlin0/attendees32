document.addEventListener("DOMContentLoaded", function () {
  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-toggle-target]");
    if (!button) return;
    var element = document.querySelector(button.getAttribute("data-toggle-target"));
    if (!element) return;
    element.style.display = element.style.display === "none" ? "" : "none";
  });
});
