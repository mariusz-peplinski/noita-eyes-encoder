(function () {
  'use strict';
  var E = window.NoitaEyes;
  var $ = function (id) { return document.getElementById(id); };

  // ---------------------------------------------------------------- mode switch

  // Magik's script switches the tab panels; this only opens a tab from code.
  function setMode(m) {
    var tab = $('tab-' + m);
    if (tab.getAttribute('aria-selected') !== 'true') tab.click();
  }

  function flash(el, text) {
    el.textContent = text;
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.textContent = ''; }, 2500);
  }
  function showError(el, text, field) {
    el.hidden = !text;
    el.textContent = text ? '× Error: ' + text : '';
    if (text) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
  }
  function copyText(text, statusEl) {
    navigator.clipboard.writeText(text).then(
      function () { flash(statusEl, 'Copied'); },
      function () { flash(statusEl, 'Copy failed'); });
  }

  // ---------------------------------------------------------------- encode

  var canvas = $('canvas'), ctx = canvas.getContext('2d');
  var zoom = 2, theme = 'white';

  function updateEncode() {
    var symbols;
    try {
      symbols = E.splitMessages($('plain').value).map(E.encode).filter(function (s) { return s.length; });
      showError($('encode-error'), '', $('plain'));
    } catch (err) {
      showError($('encode-error'), err.message, $('plain'));
      return; // keep the last good image
    }
    $('numbers-out').value = symbols.map(function (s) { return s.join(' '); }).join('\n');
    // The image is drawn at the chosen size, one block of pixels per eye pixel.
    var img = E.render(symbols.map(function (s) { return E.symbolsToRows(s); }), zoom, theme);
    canvas.width = img.width;
    canvas.height = img.height;
    ctx.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
    fitCanvas();
  }

  // Show every image pixel on a whole number of screen pixels. Without this a
  // scaled display (125 %, 150 %, browser zoom) makes the browser resample the
  // preview unevenly. The image itself is not affected.
  function fitCanvas() {
    var dpr = window.devicePixelRatio || 1;
    var k = Math.max(1, Math.round(dpr)) / dpr;
    canvas.style.width = canvas.width * k + 'px';
    canvas.style.height = canvas.height * k + 'px';
  }
  window.addEventListener('resize', fitCanvas); // browser zoom fires resize

  $('plain').addEventListener('input', updateEncode);
  document.querySelectorAll('input[name="zoom"]').forEach(function (r) {
    r.addEventListener('change', function () { zoom = Number(r.value); updateEncode(); });
  });
  document.querySelectorAll('input[name="theme"]').forEach(function (r) {
    r.addEventListener('change', function () { theme = r.value; updateEncode(); });
  });

  $('copy-image').addEventListener('click', function () {
    var status = $('image-status');
    if (!navigator.clipboard || !window.ClipboardItem) { flash(status, 'This browser cannot copy images. Use Download.'); return; }
    var blob = new Promise(function (resolve) { canvas.toBlob(resolve, 'image/png'); });
    navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(
      function () { flash(status, 'Copied at ' + zoom + 'x'); },
      function () { flash(status, 'Copy failed. Use Download.'); });
  });
  $('save-image').addEventListener('click', function () {
    canvas.toBlob(function (blob) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'eyes-' + zoom + 'x-' + theme + '.png';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }, 'image/png');
  });
  $('copy-numbers').addEventListener('click', function () { copyText($('numbers-out').value, $('numbers-status')); });

  // ---------------------------------------------------------------- decode

  function updateDecode() {
    try {
      $('plain-out').value = E.parseNumbers($('numbers-in').value).map(E.decode).join('\n');
      showError($('decode-error'), '', $('numbers-in'));
    } catch (err) {
      $('plain-out').value = '';
      showError($('decode-error'), err.message, $('numbers-in'));
    }
  }
  $('numbers-in').addEventListener('input', updateDecode);
  $('copy-text').addEventListener('click', function () { copyText($('plain-out').value, $('text-status')); });

  function readImageFile(file) {
    createImageBitmap(file).then(function (bmp) {
      var c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      var g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(bmp, 0, 0);
      var messages = E.readImage(g.getImageData(0, 0, c.width, c.height)).map(E.rowsToSymbols);
      $('numbers-in').value = messages.map(function (s) { return s.join(' '); }).join('\n');
      updateDecode();
      var n = messages.reduce(function (a, s) { return a + s.length; }, 0);
      flash($('read-status'), 'Read ' + n + ' symbols from the image');
    }).catch(function (err) {
      showError($('decode-error'), /eyes/.test(err.message) ? err.message : 'Could not open this file as an image.', $('numbers-in'));
    });
  }

  $('pick-image').addEventListener('click', function () { $('file').click(); });
  $('file').addEventListener('change', function () {
    if ($('file').files[0]) readImageFile($('file').files[0]);
    $('file').value = '';
  });
  function imageFrom(dataTransfer) {
    var files = dataTransfer ? dataTransfer.files : [];
    for (var i = 0; i < files.length; i++) if (/^image\//.test(files[i].type)) return files[i];
    return null;
  }
  document.addEventListener('paste', function (e) {
    var f = imageFrom(e.clipboardData);
    if (!f) return; // plain text pastes as usual
    e.preventDefault();
    setMode('decode');
    readImageFile(f);
  });
  var panel = $('panel-decode');
  panel.addEventListener('dragover', function (e) { e.preventDefault(); panel.classList.add('is-drag'); });
  panel.addEventListener('dragleave', function () { panel.classList.remove('is-drag'); });
  panel.addEventListener('drop', function (e) {
    e.preventDefault();
    panel.classList.remove('is-drag');
    var f = imageFrom(e.dataTransfer);
    if (f) readImageFile(f);
    else showError($('decode-error'), 'Drop an image file.', $('numbers-in'));
  });

  // ---------------------------------------------------------------- start

  $('plain').value = 'What is more valuable gold or the knowledge to make gold?';
  updateEncode();
})();
