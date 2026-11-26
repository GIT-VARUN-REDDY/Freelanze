// Runs before first paint so the saved theme applies without a flash. External file because the CSP forbids inline scripts.
(function () {
  try {
    var t = localStorage.getItem('freelanze-theme');
    if (t === 'dark' || t === 'light') document.documentElement.setAttribute('data-theme', t);
  } catch (e) { /* storage blocked: fall back to the system setting */ }
})();
