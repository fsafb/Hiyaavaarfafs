// Runs inside website pages when "Hide cookie banners" is on. The banners themselves are hidden by the blocking lists;
// many of them also freeze the page behind them (no scrolling). When one of the known banner boxes is in the page,
// this gives the scrolling back. Pages without such a box are left alone.
(function () {
  var BOXES = '#onetrust-consent-sdk, #CybotCookiebotDialog, .qc-cmp2-container, #qc-cmp2-container, #didomi-host, #usercentrics-root, [id^="sp_message_container"], ' +
              '#truste-consent-track, .osano-cm-window, #iubenda-cs-banner, #BorlabsCookieBox, #cmplz-cookiebanner-container, .cky-consent-container, #cmpbox, .fc-consent-root, #tarteaucitronRoot, #axeptio_overlay';
  var tries = 0, done = false;
  function look() {
    if (done || !document.documentElement) return;
    if (document.querySelector(BOXES)) {
      done = true;
      var s = document.createElement('style');
      s.textContent = 'html, body { overflow: auto !important; position: static !important; height: auto !important; touch-action: auto !important; }';
      document.documentElement.appendChild(s);
    } else if (++tries < 20) setTimeout(look, 500);         // banners often arrive a little after the page
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', look); else look();
})();
