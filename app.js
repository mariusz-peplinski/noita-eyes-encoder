(function () {
  'use strict';
  var E = window.NoitaEyes;
  var $ = function (id) { return document.getElementById(id); };

  // ---------------------------------------------------------------- mode switch

  var tabs = { encode: $('tab-encode'), decode: $('tab-decode') };
  var panels = { encode: $('panel-encode'), decode: $('panel-decode') };
  var mode = 'encode';
  function setMode(m) {
    mode = m;
    Object.keys(tabs).forEach(function (k) {
      tabs[k].setAttribute('aria-selected', String(k === m));
      panels[k].hidden = k !== m;
    });
  }
  tabs.encode.addEventListener('click', function () { setMode('encode'); });
  tabs.decode.addEventListener('click', function () { setMode('decode'); });

  function flash(el, text) {
    el.textContent = text;
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.textContent = ''; }, 2500);
  }
  function showError(el, text) {
    el.hidden = !text;
    el.textContent = text || '';
  }
  function copyText(text, statusEl) {
    navigator.clipboard.writeText(text).then(
      function () { flash(statusEl, 'Copied'); },
      function () { flash(statusEl, 'Copy failed'); });
  }

  // ---------------------------------------------------------------- encode

  var canvas = $('canvas'), ctx = canvas.getContext('2d');
  var zoom = 2;

  function updateEncode() {
    var symbols;
    try {
      symbols = E.splitMessages($('plain').value).map(E.encode).filter(function (s) { return s.length; });
      showError($('encode-error'), '');
    } catch (err) {
      showError($('encode-error'), err.message);
      return; // keep the last good image
    }
    $('numbers-out').value = symbols.map(function (s) { return s.join(' '); }).join('\n');
    var img = E.render(symbols.map(function (s) { return E.symbolsToRows(s); }), zoom);
    canvas.width = img.width;
    canvas.height = img.height;
    ctx.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  }

  $('plain').addEventListener('input', updateEncode);
  document.querySelectorAll('[data-zoom]').forEach(function (b) {
    b.addEventListener('click', function () {
      zoom = Number(b.dataset.zoom);
      document.querySelectorAll('[data-zoom]').forEach(function (o) {
        o.setAttribute('aria-pressed', String(o === b));
      });
      updateEncode();
    });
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
      a.download = 'eyes-' + zoom + 'x.png';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }, 'image/png');
  });
  $('copy-numbers').addEventListener('click', function () { copyText($('numbers-out').value, $('numbers-status')); });

  // ---------------------------------------------------------------- decode

  function updateDecode() {
    try {
      $('plain-out').value = E.parseNumbers($('numbers-in').value).map(E.decode).join('\n');
      showError($('decode-error'), '');
    } catch (err) {
      $('plain-out').value = '';
      showError($('decode-error'), err.message);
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
      showError($('decode-error'), /eyes/.test(err.message) ? err.message : 'Could not open this file as an image.');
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
  var panel = panels.decode;
  panel.addEventListener('dragover', function (e) { e.preventDefault(); panel.classList.add('drag'); });
  panel.addEventListener('dragleave', function () { panel.classList.remove('drag'); });
  panel.addEventListener('drop', function (e) {
    e.preventDefault();
    panel.classList.remove('drag');
    var f = imageFrom(e.dataTransfer);
    if (f) readImageFile(f);
    else showError($('decode-error'), 'Drop an image file.');
  });

  // ---------------------------------------------------------------- start

  $('plain').value = 'What is more valuable gold or the knowledge to make gold?';
  updateEncode();
})();
