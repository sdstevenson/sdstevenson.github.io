/* Selecting a move in the list shows the hangar layout after that move. */
(function () {
  document.querySelectorAll('[data-moves]').forEach(function (root) {
    var images = Array.prototype.slice.call(root.querySelectorAll('.moves_map img'));
    var buttons = Array.prototype.slice.call(root.querySelectorAll('.moves_item'));
    var active = 0;

    // Layouts that are not shown wait in data-src until the section nears the screen.
    function load(image) {
      if (!image.dataset.src) return;
      image.src = image.dataset.src;
      delete image.dataset.src;
    }
    if ('IntersectionObserver' in window) {
      var near = new IntersectionObserver(function (entries) {
        if (entries.some(function (entry) { return entry.isIntersecting; })) { near.disconnect(); images.forEach(load); }
      }, { rootMargin: '600px 0px' });
      near.observe(root);
    } else images.forEach(load);

    function show(index) {
      active = index;
      var image = images[index];
      load(image);
      // The layout on screen stays until the next one can be drawn.
      var swap = function () {
        if (active === index) images.forEach(function (other) { other.classList.toggle('is-active', other === image); });
      };
      if (image.complete) swap(); else image.decode().then(swap, swap);
      buttons.forEach(function (button, i) {
        button.classList.toggle('is-active', i === index);
        button.setAttribute('aria-pressed', i === index ? 'true' : 'false');
      });
    }

    // data-moves-start="end" opens the list scrolled to its last moves (the arrivals, with their ADS-B updates).
    var list = root.querySelector('.moves_list');
    if (list && root.getAttribute('data-moves-start') === 'end') list.scrollTop = list.scrollHeight;

    buttons.forEach(function (button, index) {
      button.addEventListener('click', function () { show(index); });
    });
    root.addEventListener('keydown', function (event) {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      var next = Math.min(buttons.length - 1, Math.max(0, active + (event.key === 'ArrowDown' ? 1 : -1)));
      if (next === active) return;
      event.preventDefault();
      show(next);
      buttons[next].focus();
    });
  });
})();
