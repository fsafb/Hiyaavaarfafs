// Hiyaa's bunny, drawn as SVG. Used for the empty screens.
(function(){
document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute"><defs>  <filter id="blur" x="-30%" y="-200%" width="160%" height="500%"><feGaussianBlur stdDeviation="4"/></filter>  <linearGradient id="body-pink" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a2340"/><stop offset="1" stop-color="#22101b"/></linearGradient>  <linearGradient id="body-dark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd0e3"/><stop offset="1" stop-color="#ec8fb6"/></linearGradient>  <linearGradient id="screen-pink" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#ffd9e8"/></linearGradient>  <linearGradient id="screen-dark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#47233d"/><stop offset="1" stop-color="#1f0d18"/></linearGradient>  <linearGradient id="ear-pink" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb0d1"/><stop offset="1" stop-color="#ff7fb0"/></linearGradient>  <linearGradient id="ear-dark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f56aa2"/><stop offset="1" stop-color="#d1447d"/></linearGradient></defs></svg>');
const T={
 pink:{k:'pink',flat:'#2e1322',screenFlat:'#fff0f6',face:'#2a1020',blush:'#ff7fb0',pop:'#ffffff',popOp:.85,hot:'#e9548f',shadow:'#7a1e46',shOp:.3,edge:.12,gloss:0,detail:'#ffd9e8'},
 dark:{k:'dark',flat:'#f4a6c6',screenFlat:'#2a1020',face:'#ffe3ee',blush:'#ff7fb0',pop:'#fff1d6',popOp:.6,hot:'#f0609a',shadow:'#000',shOp:.5,edge:.45,gloss:.16,detail:'#2a1020'}
};
const EAR='M-14 4C-18-30-13-64 0-68C13-64 18-30 14 4Z';
const heart=(x,y,s,f,r=0)=>`<path transform="translate(${x} ${y}) rotate(${r}) scale(${s}) translate(-78 -20.25)" d="M78 16c2-4 8-3 8 2 0 4-8 9-8 9s-8-5-8-9c0-5 6-6 8-2z" fill="${f}"/>`;
const sp=(x,y,s,t)=>`<path transform="translate(${x} ${y}) scale(${s})" d="M0-10Q1-1 10 0Q1 1 0 10Q-1 1-10 0Q-1-1 0-10Z" fill="${t.pop}" opacity="${t.popOp}"/>`;
const sparkles=t=>sp(33,46,1.05,t)+sp(172,58,.62,t)+sp(166,168,.5,t)+`<circle cx="24" cy="150" r="2.6" fill="${t.pop}" opacity="${t.popOp}"/><circle cx="150" cy="26" r="2.2" fill="${t.pop}" opacity="${t.popOp}"/>`;
const ear=(x,rot,t,fill,inner=true)=>`<g transform="translate(${x} 70) rotate(${rot})"><path d="${EAR}" fill="${fill}"/>${inner?`<path d="${EAR}" transform="translate(0 -9) scale(.48 .62)" fill="url(#ear-${t.k})"/>`:''}</g>`;
const eye=(x,t)=>`<ellipse cx="${x}" cy="112" rx="8.6" ry="9.6" fill="${t.face}"/><circle cx="${x-3}" cy="108.5" r="3.2" fill="#fff"/><circle cx="${x+3.4}" cy="115.6" r="1.5" fill="#fff" opacity=".9"/>`;
const blush=(fx,d,t)=>`<ellipse cx="${fx-d}" cy="128" rx="8.5" ry="5" fill="${t.blush}" opacity=".8"/><ellipse cx="${fx+d}" cy="128" rx="8.5" ry="5" fill="${t.blush}" opacity=".8"/>`;
const mouth=(fx,t)=>`<ellipse cx="${fx}" cy="121.5" rx="4" ry="3" fill="${t.face}"/><path d="M${fx-10} 127q5 7 10 0q5 7 10 0" fill="none" stroke="${t.face}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;
const shadow=t=>`<ellipse cx="100" cy="179" rx="56" ry="7" fill="${t.shadow}" opacity="${t.shOp}" filter="url(#blur)"/>`;
const body=(t,sx=45,sw=110)=>`<rect x="30" y="62" width="140" height="108" rx="38" fill="url(#body-${t.k})"/><path d="M62 69.5Q100 64 138 69.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity="${t.edge}"/>
 <rect x="${sx}" y="76" width="${sw}" height="80" rx="26" fill="url(#screen-${t.k})"/><rect x="${sx+1}" y="77" width="${sw-2}" height="78" rx="25" fill="none" stroke="${t.face}" stroke-width="2" opacity=".1"/>
 ${t.gloss?`<path d="M${sx+14} 104C${sx+14} 93 ${sx+21} 87 ${sx+33} 87" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity="${t.gloss}"/>`:''}`;
const face=(t,fx=100,d=37)=>eye(fx-20,t)+eye(fx+20,t)+mouth(fx,t)+blush(fx,d,t);
const ears=t=>ear(72,-10,t,`url(#body-${t.k})`)+ear(128,10,t,`url(#body-${t.k})`);
const wrap=(inner,tf='translate(100 104) scale(.8) translate(-100 -92)')=>`<g transform="${tf}">${inner}</g>`;
const wink=t=>eye(80,t)+`<path d="M111 115q9-11 18 0" fill="none" stroke="${t.face}" stroke-width="5" stroke-linecap="round"/>`+mouth(100,t)+blush(100,37,t);
const sleepFace=t=>`<path d="M71 113q9 7 18 0M111 113q9 7 18 0" fill="none" stroke="${t.face}" stroke-width="5" stroke-linecap="round"/>${mouth(100,t)}${blush(100,37,t)}`;
const zz=`<text x="150" y="58" font-size="24" font-weight="800" fill="#f9c9dc">z</text><text x="168" y="40" font-size="17" font-weight="800" fill="#f9c9dc">z</text>`;
const crown=`<g><path d="M81 65L78 43 91 54 100 36 109 54 122 43 119 65Z" fill="#ffd36b" stroke="#c98f1f" stroke-width="2.5" stroke-linejoin="round"/><circle cx="100" cy="36" r="4" fill="#ff7fb0"/><circle cx="78" cy="43" r="3.2" fill="#fff1d6"/><circle cx="122" cy="43" r="3.2" fill="#fff1d6"/></g>`;
window.Bunny={
 king:w=>`<svg viewBox="0 0 200 200">${wrap(shadow(T.dark)+ears(T.dark)+body(T.dark)+(w?wink(T.dark):face(T.dark))+crown)}</svg>`,
 fallen:()=>`<svg viewBox="0 0 200 200">${wrap(shadow(T.dark)+ears(T.dark)+body(T.dark)+eye(80,T.dark)+eye(120,T.dark)+`<path d="M92 128h16" stroke="${T.dark.face}" stroke-width="4" stroke-linecap="round"/>`+blush(100,37,T.dark)+`<g transform="translate(150 150) rotate(28) scale(.7) translate(-100 -50)">${crown}</g>`)}</svg>`,
 app:()=>`<svg viewBox="0 0 200 200">${wrap(ears(T.pink)+body(T.pink)+wink(T.pink),'translate(100 118) scale(.92) translate(-100 -92)')}</svg>`,
 glyph:()=>`<svg viewBox="0 0 24 24" width="27" height="27" fill="#fff"><ellipse cx="8.2" cy="6.4" rx="2.6" ry="5.4" transform="rotate(-10 8.2 6.4)"/><ellipse cx="15.8" cy="6.4" rx="2.6" ry="5.4" transform="rotate(10 15.8 6.4)"/><rect x="4" y="9.6" width="16" height="12.4" rx="5.4"/></svg>`,
 sleeping:()=>`<svg viewBox="0 0 200 200">${wrap(shadow(T.dark)+ears(T.dark)+body(T.dark)+sleepFace(T.dark)+zz)}</svg>`,
 winking:()=>`<svg viewBox="0 0 200 200">${wrap(shadow(T.dark)+ears(T.dark)+body(T.dark)+wink(T.dark))}</svg>`};
})();
