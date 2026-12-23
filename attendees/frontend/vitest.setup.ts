// DevExtreme polls for its theme stylesheet on a timer that can fire after a test's DOM is gone, which
// fails the run although every test passed. This marker tells it the theme is already there.
if (typeof document !== 'undefined') {
  const style = document.createElement('style');
  style.textContent = '.dx-theme-marker { font-family: "dx.generic.light"; }';
  document.head.appendChild(style);
}
