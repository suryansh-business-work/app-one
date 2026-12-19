(function () {
  function json(url, body) {
    return fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { if (r.ok) return b; var e = new Error(b.error || 'This did not work. Try again.'); e.fields = b.fields || {}; throw e; }); });
  }
  function upload(api, file) {
    return json(api + '/files', { name: file.name, size: file.size }).then(function (up) {
      var n = 0;
      function next() {
        if (n * up.partBytes >= file.size) return up.upload;
        var piece = file.slice(n * up.partBytes, (n + 1) * up.partBytes);
        return fetch(api + '/files/' + up.upload + '/' + n, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: piece }).then(function (r) {
          if (!r.ok) throw new Error('The file could not be sent. Try again.');
          n += 1;
          return next();
        });
      }
      return next();
    });
  }
  function each(list, work) { Array.prototype.forEach.call(list, work); }
  each(document.querySelectorAll('form[data-cms-form]'), function (form) {
    if (form.dataset.cmsReady) return;
    form.dataset.cmsReady = '1';
    var api = form.dataset.cmsApi;
    var status = form.querySelector('[data-cms-status]');
    var sum = form.querySelector('[data-cms-question]');
    var button = form.querySelector('button');
    var asked = null;
    function ask() {
      return json(api + '/challenge').then(function (c) {
        asked = c.ask ? c : null;
        sum.hidden = !c.ask;
        sum.querySelector('span').textContent = c.question || '';
        sum.querySelector('input').value = '';
      });
    }
    function say(text, bad) { status.textContent = text; status.className = bad ? 'cms-error' : ''; }
    function wrong(fields) {
      each(form.querySelectorAll('.cms-error[data-for]'), function (x) { x.remove(); });
      each(form.elements, function (x) { x.removeAttribute('aria-invalid'); });
      var first = null;
      Object.keys(fields).forEach(function (key) {
        var box = form.elements[key];
        if (!box || !box.parentNode) return;
        var note = document.createElement('span');
        note.className = 'cms-error';
        note.dataset.for = key;
        note.textContent = fields[key];
        box.setAttribute('aria-invalid', 'true');
        box.parentNode.appendChild(note);
        first = first || box;
      });
      if (first) first.focus();
    }
    form.addEventListener('focusin', function once() { form.removeEventListener('focusin', once); ask().catch(function () {}); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var body = { pageUrl: location.href };
      var files = [];
      each(form.elements, function (x) {
        if (!x.name) return;
        if (x.type === 'file') each(x.files, function (f) { files.push([x.name, f]); });
        else if (x.value) body[x.name] = x.value;
      });
      if (form.dataset.cmsType) body[form.dataset.cmsForm === 'newsletter' ? 'source' : 'formType'] = form.dataset.cmsType;
      if (asked) body.challenge = asked.challenge;
      button.disabled = true;
      wrong({});
      say('Sending…');
      files.reduce(function (before, one) {
        return before.then(function () { return upload(api, one[1]); }).then(function (token) {
          if (one[0] === 'files') (body.files = body.files || []).push(token);
          else body[one[0]] = token;
        });
      }, Promise.resolve())
        .then(function () { return json(form.dataset.cmsTo, body); })
        .then(function (done) { form.reset(); say(form.dataset.cmsThanks || done.message || 'Thank you.'); })
        .catch(function (error) { say(error.message, true); wrong(error.fields || {}); })
        .then(function () { button.disabled = false; return asked ? ask() : null; })
        .catch(function () {});
    });
  });
})();
