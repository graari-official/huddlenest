// Applies this device's saved theme before the app paints (kept as a file because the CSP forbids inline scripts).
try {
  var t = localStorage.getItem('fh-theme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  var colors = { light: '#FBF7F3', dark: '#0A0A0A' };
  if (t === 'light' || t === 'dark') document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) { m.setAttribute('content', colors[t]); });
} catch (e) {}
