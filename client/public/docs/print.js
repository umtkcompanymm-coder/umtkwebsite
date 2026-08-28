// 📋 Test-Report — Print button handler (external file so CSP script-src-attr 'none' doesn't block it)
document.addEventListener('DOMContentLoaded', function () {
  var btn = document.getElementById('print-btn');
  if (btn) btn.addEventListener('click', function () { window.print(); });
});
