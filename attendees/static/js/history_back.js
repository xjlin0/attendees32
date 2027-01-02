document.addEventListener("click", function (event) {
  if (event.target && event.target.closest("[data-history-back]")) {
    window.history.back();
  }
});
