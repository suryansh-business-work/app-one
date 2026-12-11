(function (d) {
  var e = d.documentElement;
  e.classList.add('js');
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) e.classList.add('motion');
})(document);
