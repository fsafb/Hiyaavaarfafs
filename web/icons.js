// Line icons, 24x24. I('name') returns the SVG markup.
(function(){
const P={back:'<path d="M15 5l-7 7 7 7"/>',share:'<path d="M12 15V4M8 8l4-4 4 4M6 12v7h12v-7"/>',x:'<path d="M6 6l12 12M18 6L6 18"/>',plus:'<path d="M12 5v14M5 12h14"/>',
play:'<path d="M8 5l11 7-11 7z" fill="currentColor"/>',pause:'<path d="M8 5v14M16 5v14" stroke-width="3.5"/>',gear:'<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
spk:'<path d="M4 10v4h3l5 4V6L7 10H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',mute:'<path d="M4 10v4h3l5 4V6L7 10H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
queue:'<path d="M4 7h11M4 12h11M4 17h7"/><path d="M17 14v6l4-3z" fill="currentColor"/>',eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
flag:'<path d="M6 21V4M6 5h11l-2 4 2 4H6"/>',trash:'<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>',check:'<path d="M5 12l5 5 9-10" stroke-width="3"/>',sort:'<path d="M6 8h12M8 12h8M10 16h4"/>',
doc:'<path d="M7 3h7l4 4v14H7zM14 3v4h4"/>',img:'<rect x="4" y="5" width="16" height="14" rx="3"/><path d="M4 16l5-5 4 4 3-3 4 4"/>',lock:'<rect x="6" y="11" width="12" height="9" rx="2"/><path d="M9 11V8a3 3 0 0 1 6 0v3"/>',
speed:'<path d="M3 6l8 6-8 6zM13 6l8 6-8 6z" fill="currentColor" stroke="none"/>',more:'<circle cx="5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="19" cy="12" r="1.7" fill="currentColor"/>',
heart:'<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z" fill="currentColor" stroke="none"/>',chev:'<path d="M9 5l7 7-7 7"/>',
pen:'<path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/>',cut:'<circle cx="6.5" cy="7" r="2.5"/><circle cx="6.5" cy="17" r="2.5"/><path d="M8.7 8.3L20 18M8.7 15.7L20 6"/>',folder:'<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2.5h8.5A1.5 1.5 0 0 1 21 10v7.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-10z"/>',link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
clip:'<rect x="6" y="5" width="12" height="16" rx="2.5"/><path d="M9 5V3.5h6V5"/>',retry:'<path d="M19 12a7 7 0 1 1-2.2-5.1M19 4v4h-4"/>'};
window.I=(n,c)=>`<svg class="ic ${c||''}" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
})();
