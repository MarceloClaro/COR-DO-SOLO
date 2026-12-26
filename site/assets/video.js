/* Capítulos e botões de tempo da página do vídeo. */
(function () {
  var v = document.getElementById('video');
  var caps = Array.prototype.slice.call(document.querySelectorAll('.cap'));
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button.ir');
    if (!b || !v) return;
    v.currentTime = parseFloat(b.dataset.t) + 0.01;
    v.scrollIntoView({behavior: 'smooth', block: 'center'});
    var p = v.play(); if (p && p.catch) p.catch(function () {});
  });
  if (v) v.addEventListener('timeupdate', function () {
    var t = v.currentTime;
    caps.forEach(function (c) {
      c.classList.toggle('atual', t >= parseFloat(c.dataset.t) && t < parseFloat(c.dataset.fim));
    });
  });
})();
