/**
 * DashApp chat button: puts a "Chat with us" button on your site, which opens your support chat in a small window.
 *
 *   <script defer src="https://support.example.com/chat.js" data-org="your-organization"></script>
 *
 * Optional: data-label="Ask us" for other words, data-color="#0b5" for another colour.
 * It sends the page's address without what is after "?" or "#", so the team sees where a chat started. It keeps
 * nothing in your visitors' browsers on your site.
 */
(function () {
  'use strict';
  var script = document.currentScript;
  var org = script && script.getAttribute('data-org');
  if (!org) return;
  var label = script.getAttribute('data-label') || 'Chat with us';
  var here = location.origin + location.pathname;
  var page = new URL(script.src).origin + '/help/' + encodeURIComponent(org) + '?tab=chat&from=' + encodeURIComponent(here);
  var button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483000;padding:12px 18px;border:0;border-radius:24px;font:600 15px/1.2 system-ui,sans-serif;color:#fff;cursor:pointer;box-shadow:0 2px 12px rgba(0,0,0,.25)';
  button.style.background = '#1f1d2b';
  // A colour the browser does not know is left out, and the button keeps ours.
  button.style.background = script.getAttribute('data-color') || '#1f1d2b';
  var open;
  button.addEventListener('click', function () {
    if (open && !open.closed) {
      open.focus();
      return;
    }
    open = window.open(page, 'dashapp-chat', 'popup,width=420,height=680');
    // A browser that opens no windows, like the ones inside some apps, goes to the page itself.
    if (!open) location.assign(page);
  });
  function add() {
    document.body.appendChild(button);
  }
  if (document.body) add();
  else document.addEventListener('DOMContentLoaded', add);
})();
