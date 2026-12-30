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
search:'<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',home:'<path d="M4 11l8-7 8 7v8.5a.5.5 0 0 1-.5.5H14v-6h-4v6H4.5a.5.5 0 0 1-.5-.5V11z"/>',menu:'<path d="M5 7h14M5 12h14M5 17h14"/>',down:'<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
shield:'<path d="M12 3l7 2.8v5.4c0 4.3-2.9 7.8-7 9.8-4.1-2-7-5.5-7-9.8V5.8L12 3z"/>',reload:'<path d="M19 12a7 7 0 1 1-2.2-5.1M19 4v4h-4"/>',crown:'<path d="M4 18h16M4.5 15l-1-8 5 4L12 5l3.5 6 5-4-1 8h-15z"/>',clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
cam:'<rect x="3" y="7" width="12" height="10" rx="2.5"/><path d="M15 11l6-3v8l-6-3"/>',desk:'<rect x="3" y="5" width="18" height="11" rx="2"/><path d="M9 20h6M12 16v4"/>',stopplay:'<circle cx="12" cy="12" r="8.5"/><path d="M10 9v6M14 9v6"/>',mask:'<path d="M3 10c3-2 6-2 9 0 3-2 6-2 9 0-.5 4-2.5 6-5 6-1.6 0-2.8-1-4-2.2C10.800 15 9.600 16 8 16c-2.500 0-4.500-2-5-6z"/>',
star:'<path d="M12 4l2.5 5.200 5.700.700-4.200 3.900 1.100 5.700L12 16.700 6.900 19.500 8 13.800 3.800 9.900l5.700-.700L12 4z"/>',globe:'<circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500c2.500 2.300 3.800 5.200 3.800 8.500s-1.300 6.200-3.800 8.500c-2.500-2.300-3.800-5.200-3.800-8.500S9.500 5.800 12 3.500z"/>',
clip:'<rect x="6" y="5" width="12" height="16" rx="2.5"/><path d="M9 5V3.5h6V5"/>',retry:'<path d="M19 12a7 7 0 1 1-2.2-5.1M19 4v4h-4"/>'};
window.I=(n,c)=>`<svg class="ic ${c||''}" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
})();
